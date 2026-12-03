const SECTIONS = ['Today', 'My Book', 'Markets', 'Knowledge'];

export function App() {
  return (
    <header>
      {SECTIONS.map((label) => (
        <span key={label}>{label}</span>
      ))}
    </header>
  );
}
