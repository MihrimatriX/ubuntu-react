// Announces events when their reminder time comes. Mounted once by the desktop, so it works with Calendar closed.
import { useEffect } from "react";
import { dueReminders } from "../../lib/events";
import { ICONS } from "../../os/icons";
import { notify, useOS } from "../../os/store";
import { formatTime } from "../clocks/model";

const CHECK_MS = 15_000;

export function useReminders() {
  useEffect(() => {
    let last = Date.now();
    const timer = setInterval(() => {
      const now = Date.now();
      const { calendarEvents, clock24 } = useOS.getState().settings;
      for (const { event, at } of dueReminders(calendarEvents, last, now)) {
        const day = at.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
        notify({
          title: event.title,
          body: [
            event.start === undefined ? day : `${day}, ${formatTime(at.getHours(), at.getMinutes(), clock24)}`,
            event.location,
          ]
            .filter(Boolean)
            .join(" · "),
          icon: ICONS.calendar,
        });
      }
      last = now;
    }, CHECK_MS);
    return () => clearInterval(timer);
  }, []);
}
