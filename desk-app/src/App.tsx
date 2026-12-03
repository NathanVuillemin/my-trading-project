import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { Placeholder } from './shell/Placeholder';
import { Shell } from './shell/Shell';
import { SECTIONS } from './shell/nav';

function PlaceholderRoute() {
  const { section, page } = useParams();
  const s = SECTIONS.find((x) => x.id === section);
  const p = s?.pages.find((x) => x.id === (page ?? s.pages[0].id));
  return <Shell>{p ? <Placeholder v1={p.v1} /> : <Navigate to="/book/bias/USD" replace />}</Shell>;
}

// Task 5 replaces this with the real Bias page.
function BiasStub() {
  const { item } = useParams();
  return (
    <Shell>
      <section className="pane pane-wide">Bias: {item}</section>
    </Shell>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/book/bias/USD" replace />} />
      
      <Route path="/book/bias" element={<Navigate to="/book/bias/USD" replace />} />
      <Route path="/book/bias/:item" element={<BiasStub />} />
      <Route path="/markets" element={<Navigate to="/markets/regime" replace />} />
      <Route path="/knowledge" element={<Navigate to="/knowledge/playbook" replace />} />
      <Route path="/book" element={<Navigate to="/book/bias/USD" replace />} />
      <Route path="/:section/:page?" element={<PlaceholderRoute />} />
      <Route path="*" element={<Navigate to="/book/bias/USD" replace />} />
    </Routes>
  );
}
