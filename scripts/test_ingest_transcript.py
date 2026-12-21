"""Tests for ingest-transcript.py's Apple Podcasts and audio paths. Run: python -m unittest scripts/test_ingest_transcript.py"""
import importlib.util, pathlib, unittest

spec = importlib.util.spec_from_file_location("ingest", pathlib.Path(__file__).with_name("ingest-transcript.py"))
ing = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ing)

LOOKUP = {"results": [
    {"wrapperType": "track", "kind": "podcast", "collectionName": "MacroVoices"},
    {"wrapperType": "podcastEpisode", "trackId": 111, "trackName": "Old one", "episodeUrl": "https://cdn.example/old.mp3",
     "releaseDate": "2026-11-05T00:00:00Z"},
    {"wrapperType": "podcastEpisode", "trackId": 1000700123456, "trackName": "MacroVoices #563 Someone: Topic",
     "episodeUrl": "https://cdn.example/563.mp3?x=1", "releaseDate": "2026-12-17T22:00:00Z", "collectionName": "MacroVoices"},
]}


class Apple(unittest.TestCase):
    URL = "https://podcasts.apple.com/gb/podcast/macrovoices-563/id1079172742?i=1000700123456"

    def test_apple_ids(self):
        self.assertEqual(ing.apple_ids(self.URL), ("1079172742", "1000700123456"))
        self.assertEqual(ing.apple_ids("https://podcasts.apple.com/us/podcast/x/id42"), ("42", None))

    def test_apple_episode_picks_track(self):
        seen = []
        ep = ing.apple_episode(self.URL, get_json=lambda u: seen.append(u) or LOOKUP)
        self.assertIn("id=1079172742", seen[0])
        self.assertEqual(ep, {"title": "MacroVoices #563 Someone: Topic", "audio": "https://cdn.example/563.mp3?x=1",
                              "date": "2026-12-17", "show": "MacroVoices"})

    def test_show_link_without_episode_refused(self):
        with self.assertRaises(SystemExit) as e:
            ing.apple_episode("https://podcasts.apple.com/us/podcast/x/id42", get_json=lambda u: LOOKUP)
        self.assertIn("episode", str(e.exception))

    def test_episode_not_in_lookup_refused(self):
        with self.assertRaises(SystemExit) as e:
            ing.apple_episode("https://podcasts.apple.com/us/podcast/x/id42?i=999", get_json=lambda u: LOOKUP)
        self.assertIn("not found", str(e.exception))


class Audio(unittest.TestCase):
    def test_is_audio(self):
        for s in ["talk.mp3", "C:/x/Episode.M4A", "https://cdn.example/ep.mp3?token=1", "a.wav"]:
            self.assertTrue(ing.is_audio(s), s)
        for s in ["notes.txt", "https://youtu.be/abc", "https://site.com/page", "doc.pdf"]:
            self.assertFalse(ing.is_audio(s), s)


if __name__ == "__main__":
    unittest.main()
