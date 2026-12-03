export function Placeholder({ v1 }: { v1: string | null }) {
  return (
    <section className="pane pane-wide">
      <p>This page is not in v2 yet.</p>
      <p>{v1 ? <a href={`../${v1}`}>Open it in the current desk</a> : 'New page, coming in a later stage'}</p>
    </section>
  );
}
