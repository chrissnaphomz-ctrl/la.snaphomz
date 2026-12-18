import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./App";
import { build } from "./city";
import "./styles.css";
// Feature stylesheets. Each is scoped to its own prefix (disc-, prop-, nav-, mc-, loc-, ask-) so
// they can sit beside the story chrome without touching it. Imported once, here, so the lead owns
// the single place styles enter the bundle.
import "./discovery/styles.css";
import "./property/styles.css";
import "./intelligence/styles.css";
import "./map/styles.css";
import "./navigation/styles.css";
import "./search/styles.css";

document.documentElement.dataset.build = build;
console.info(`Snaphomz neighborhoods build ${build}`);

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { message: string | null }> {
  state = { message: null as string | null };

  static getDerivedStateFromError(error: unknown) {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render() {
    if (this.state.message) {
      return (
        <div className="splash">
          <div className="splash-mark">snaphomz</div>
          <p>Something broke: {this.state.message}</p>
          <p className="build">build {build}</p>
          <p>
            <a href="#/" onClick={() => window.location.reload()} style={{ color: "#DCF763" }}>
              Reload
            </a>
          </p>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>,
);
