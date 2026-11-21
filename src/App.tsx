import { useCallback, useState, useSyncExternalStore, type MouseEvent } from "react";
import "./App.css";
import "./Table.css";
import { Modal } from "./components/Modal";
import { navigate, useRoute } from "./lib/router";
import { setSoundEnabled, soundEnabled, subscribeSound } from "./lib/sound";
import { Home, JoinScreen } from "./screens/Home";
import { RoomScreen } from "./screens/RoomScreen";
import { RulesContent, RulesPage, type RulesTopic } from "./screens/Rules";

function App() {
  const route = useRoute();
  const sound = useSyncExternalStore(subscribeSound, soundEnabled);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [rulesTopic, setRulesTopic] = useState<RulesTopic | undefined>(undefined);
  const onRulesTopic = useCallback((topic: RulesTopic | undefined) => setRulesTopic(topic), []);
  const inRoom = route.name === "room";

  function goHome(event: MouseEvent) {
    // In a room the logo stays a normal link so nobody leaves a game by accident.
    if (inRoom || event.metaKey || event.ctrlKey) return;
    event.preventDefault();
    navigate("/");
  }

  return (
    <main className={`app-shell ${inRoom ? "in-room" : ""}`}>
      <div className="ambient ambient-one" aria-hidden="true" />
      <div className="ambient ambient-two" aria-hidden="true" />
      <header className="top-bar">
        <a className="brand" href="/" aria-label="Crazy Eight home" target={inRoom ? "_blank" : undefined} rel={inRoom ? "noreferrer" : undefined} onClick={goHome}>
          <span className="brand-mark" aria-hidden="true"><span>8</span></span>
          <span className="brand-name">crazy<span>eight</span></span>
        </a>
        <nav className="top-links" aria-label="Main navigation">
          {route.name === "rules" ? (
            <button className="nav-link" type="button" onClick={() => navigate("/")}>← Home</button>
          ) : (
            <button className="nav-link" type="button" onClick={() => (inRoom ? setRulesOpen(true) : navigate("/rules"))}>How to play</button>
          )}
          <span className="nav-divider" aria-hidden="true" />
          <button className="sound-button" type="button" aria-pressed={sound} onClick={() => setSoundEnabled(!sound)}>
            <span aria-hidden="true">♪</span> Sound {sound ? "on" : "off"}
          </button>
        </nav>
      </header>

      {route.name === "home" ? <Home /> : null}
      {route.name === "rules" ? <RulesPage /> : null}
      {route.name === "join" ? <JoinScreen key={route.pin} pin={route.pin} /> : null}
      {route.name === "room" ? <RoomScreen key={route.pin} pin={route.pin} onRulesTopic={onRulesTopic} /> : null}
      {route.name === "notFound" ? (
        <section className="notice-card">
          <h1 className="notice-title">Nothing here</h1>
          <p>That page does not exist. Check the link, or start from the home screen.</p>
          <button className="primary-button is-large" type="button" onClick={() => navigate("/")}>Back to home</button>
        </section>
      ) : null}

      {rulesOpen ? (
        <Modal title="Rules" onClose={() => setRulesOpen(false)} wide>
          <RulesContent topic={rulesTopic} />
        </Modal>
      ) : null}
    </main>
  );
}

export default App;
