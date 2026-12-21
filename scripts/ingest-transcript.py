"""Save a transcript into inbox/ so the idea-researcher agent can read it.

Nathan listens to podcasts and watches videos; the ideas he writes down come from them. This script
fetches the words behind an episode and drops them in inbox/ as plain text, headed by source and URL.
inbox/ is git-ignored: transcripts are the publishers' material and stay on this machine.

Usage:
  python scripts/ingest-transcript.py <url-or-file> [--title "MacroVoices #558 Mike Alkin"] [--date YYYY-MM-DD]

Handles:
  - a PDF (URL or local file), e.g. a MacroVoices transcript
      (each episode page on macrovoices.com links "Download the podcast transcript")
  - a YouTube URL, via the youtube-transcript-api package (pip install youtube-transcript-api)
  - a .txt file (copied as is), e.g. a transcript pasted from elsewhere
  - an Apple Podcasts episode link (Share -> Copy Link): the episode's MP3 is looked up through Apple's public
    iTunes lookup API, downloaded and transcribed locally with faster-whisper (free, needs ffmpeg)
  - an audio file or a direct audio URL (.mp3 .m4a .wav .aac .ogg .opus .flac), transcribed the same way

  --info  for a link to audio: print the episode title, audio URL and size, download nothing.
          Agents run this first and ask Nathan before downloading.

Writes inbox/<date>-<slug>.txt and prints the path.
"""
import argparse, datetime, io, json, os, pathlib, re, shutil, subprocess, sys, tempfile, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
INBOX = ROOT / "inbox"


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:80]


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read(), r.headers.get_content_type()


def pdf_text(data):
    import pypdf  # installed on this machine
    reader = pypdf.PdfReader(io.BytesIO(data))
    text = "\n".join(p.extract_text() or "" for p in reader.pages)
    text = re.sub(r"\s*Brought to you by Big Picture Trading Page \d+ of \d+\s*", "\n", text)  # MacroVoices footer
    return text


def youtube_text(url):
    m = re.search(r"(?:v=|youtu\.be/|shorts/)([A-Za-z0-9_-]{11})", url)
    if not m:
        sys.exit("Could not find a video id in that YouTube URL.")
    try:
        from youtube_transcript_api import YouTubeTranscriptApi
    except ImportError:
        sys.exit("Needs the youtube-transcript-api package: pip install youtube-transcript-api")
    tr = YouTubeTranscriptApi().fetch(m.group(1), languages=["en", "en-GB", "en-US"])
    return " ".join(s.text for s in tr.snippets)


AUDIO_EXTS = (".mp3", ".m4a", ".wav", ".aac", ".ogg", ".opus", ".flac")


def is_audio(src):
    return pathlib.PurePosixPath(src.split("?")[0].lower()).suffix in AUDIO_EXTS


def apple_ids(url):
    show = re.search(r"/id(\d+)", url)
    ep = re.search(r"[?&]i=(\d+)", url)
    return (show.group(1) if show else None), (ep.group(1) if ep else None)


def get_json(url):
    data, _ = fetch(url)
    return json.loads(data)


def apple_episode(url, get_json=get_json):
    """Apple Podcasts episode link -> {title, audio, date, show} via the public iTunes lookup API (latest 200 episodes)."""
    show, ep = apple_ids(url)
    if not show or not ep:
        sys.exit("That is a show link. Open the episode itself and use Share -> Copy Link (the link has ?i=...).")
    res = get_json(f"https://itunes.apple.com/lookup?id={show}&entity=podcastEpisode&limit=200")["results"]
    hit = next((r for r in res if r.get("wrapperType") == "podcastEpisode" and str(r.get("trackId")) == ep), None)
    if not hit or not hit.get("episodeUrl"):
        sys.exit("Episode not found in the show's latest 200 episodes on Apple; give the episode's MP3 link instead.")
    return {"title": hit["trackName"], "audio": hit["episodeUrl"], "date": hit.get("releaseDate", "")[:10],
            "show": hit.get("collectionName", "")}


def audio_size(url):
    req = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        n = r.headers.get("Content-Length")
    return f"{int(n) / 1e6:.0f} MB" if n else "size unknown"


def download(url, dest):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as f:
        shutil.copyfileobj(r, f, 1 << 20)


def ffmpeg():
    found = shutil.which("ffmpeg")
    link = pathlib.Path(os.environ.get("LOCALAPPDATA", "")) / "Microsoft" / "WinGet" / "Links" / "ffmpeg.exe"
    if found or link.exists():
        return found or str(link)
    sys.exit("Needs ffmpeg: winget install Gyan.FFmpeg")


def audio_text(path):
    """Local speech-to-text with faster-whisper. Audio is decoded by ffmpeg (faster-whisper's own decoder breaks on PyAV >= 19)."""
    import numpy as np
    from faster_whisper import WhisperModel
    pcm = subprocess.run([ffmpeg(), "-hide_banner", "-loglevel", "error", "-i", str(path), "-vn", "-ac", "1", "-ar", "16000",
                          "-f", "f32le", "-"], capture_output=True, check=True).stdout
    audio = np.frombuffer(pcm, dtype=np.float32)
    print(f"Transcribing {len(audio) / 16000 / 60:.1f} min of audio locally (faster-whisper small)...", file=sys.stderr)
    try:
        model = WhisperModel("small", device="cuda", compute_type="int8_float16")
        segments, _ = model.transcribe(audio, vad_filter=True)
        return " ".join(s.text.strip() for s in segments)
    except RuntimeError:  # no usable CUDA libraries: CPU
        model = WhisperModel("small", device="cpu", compute_type="int8")
        segments, _ = model.transcribe(audio, vad_filter=True)
        return " ".join(s.text.strip() for s in segments)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("source", help="URL or local file")
    ap.add_argument("--title", help="Name for the file header and file name")
    ap.add_argument("--date", help="Episode date, YYYY-MM-DD (default: the Apple episode's date, else today)")
    ap.add_argument("--info", action="store_true", help="audio links: show title, audio URL and size; download nothing")
    a = ap.parse_args()

    src = a.source
    ep = apple_episode(src) if re.match(r"https?://podcasts\.apple\.com/", src) else None
    audio_url = ep["audio"] if ep else (src if src.lower().startswith("http") and is_audio(src) else None)
    if a.info:
        if not audio_url:
            sys.exit("--info is for Apple Podcasts episode links and audio URLs.")
        print(f"Title: {ep['show'] + ' - ' + ep['title'] if ep else src}\nDate: {ep['date'] if ep else '?'}\n"
              f"Audio: {audio_url}\nSize: {audio_size(audio_url)}")
        return
    a.date = a.date or (ep["date"] if ep and ep["date"] else datetime.date.today().isoformat())
    if ep:
        a.title = a.title or f"{ep['show']} {ep['title']}"

    if audio_url:
        with tempfile.TemporaryDirectory() as tmp:
            path = pathlib.Path(tmp) / ("episode" + pathlib.PurePosixPath(audio_url.split("?")[0]).suffix)
            download(audio_url, path)
            text, kind = audio_text(path), "Apple Podcasts audio" if ep else "audio"
    elif not src.lower().startswith("http") and is_audio(src):
        if not pathlib.Path(src).exists():
            sys.exit(f"No such file: {src}")
        text, kind = audio_text(src), "audio"
    elif re.match(r"https?://(www\.)?(youtube\.com|youtu\.be)/", src):
        text, kind = youtube_text(src), "YouTube"
    elif src.lower().startswith("http"):
        data, ctype = fetch(src)
        if "pdf" in ctype or src.lower().endswith(".pdf") or data[:4] == b"%PDF":
            text, kind = pdf_text(data), "PDF"
        else:
            text, kind = data.decode("utf-8", "replace"), "web"
    else:
        p = pathlib.Path(src)
        if not p.exists():
            sys.exit(f"No such file: {p}")
        text, kind = (pdf_text(p.read_bytes()), "PDF") if p.suffix.lower() == ".pdf" else (p.read_text("utf-8", "replace"), "text")

    text = re.sub(r"[ \t]+\n", "\n", text).strip()
    if len(text) < 200:
        sys.exit(f"Only {len(text)} characters came back; nothing saved.")
    title = a.title or pathlib.Path(src).stem
    INBOX.mkdir(exist_ok=True)
    out = INBOX / f"{a.date}-{slug(title)}.txt"
    out.write_text(f"Source: {title} ({kind})\nURL: {src}\nSaved: {datetime.date.today().isoformat()}\n\n{text}\n", "utf-8")
    print(f"{out}  ({len(text):,} chars)")


if __name__ == "__main__":
    main()
