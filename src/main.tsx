// Entry: loads fonts, mirrors theme/accent settings onto <html>, and renders the current session screen.
import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/ubuntu-sans/wght.css";
import "@fontsource-variable/ubuntu-sans-mono/wght.css";
import { loadBlobs } from "./os/blobs";
import { startJournal } from "./os/journal";
import { useOS } from "./os/store";
import { Desktop } from "./shell/Desktop";
import { BootSplash, LockScreen, LoginScreen, PowerOff } from "./shell/Session";

const SCREENS = { boot: BootSplash, login: LoginScreen, off: PowerOff };

function Root() {
  const theme = useOS((state) => state.settings.theme);
  const accent = useOS((state) => state.settings.accent);
  const { largeText, reduceMotion, highContrast } = useOS((state) => state.settings);
  useEffect(() => {
    const html = document.documentElement;
    html.dataset.theme = theme;
    html.style.setProperty("--accent", accent);
    // Settings › Accessibility: Large Text scales rem-based UI by 125 % like GNOME's text-scaling-factor.
    html.style.fontSize = largeText ? "125%" : "";
    html.toggleAttribute("data-reduce-motion", reduceMotion);
    html.toggleAttribute("data-high-contrast", highContrast);
  }, [theme, accent, largeText, reduceMotion, highContrast]);
  const session = useOS((state) => state.session);
  const locked = useOS((state) => state.locked);
  if (session !== "desktop") {
    const Screen = SCREENS[session];
    return <Screen />;
  }
  return (
    <>
      <Desktop />
      {locked && <LockScreen />}
    </>
  );
}

startJournal();
const { fs, settings } = useOS.getState();
await loadBlobs(new Set([...Object.values(fs).map((node) => node.content ?? ""), settings.wallpaper]));
createRoot(document.getElementById("root")!).render(<Root />);
