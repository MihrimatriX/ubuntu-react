// A page's icon: the site's own favicon once it has loaded, a globe until then or when the site has none.
import { useState } from "react";
import { ICONS } from "../../os/icons";
import { FileText, Globe } from "../../os/symbolic";
import { hostOf } from "./url";

export function Favicon({ url }: { url: string }) {
  if (url.startsWith("about:")) return <img draggable={false} src={ICONS.firefox} alt="" className="size-4 shrink-0" />;
  if (url.startsWith("file:")) return <FileText className="size-4 shrink-0 opacity-70" />;
  return <SiteIcon key={hostOf(url)} host={hostOf(url)} />;
}

function SiteIcon({ host }: { host: string }) {
  const [state, setState] = useState<"loading" | "loaded" | "failed">("loading");
  return (
    <>
      {state !== "loaded" && <Globe className="size-4 shrink-0 opacity-70" />}
      {state !== "failed" && (
        <img
          src={`https://${host}/favicon.ico`}
          alt=""
          referrerPolicy="no-referrer"
          onLoad={() => setState("loaded")}
          onError={() => setState("failed")}
          className={`size-4 shrink-0 ${state === "loaded" ? "" : "hidden"}`}
        />
      )}
    </>
  );
}
