import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import {
  detectQuality,
  readMachineInfo,
  readQualityChoice,
  writeQualityChoice,
  type QualityChoice,
  type QualityLevel,
} from "@/lib/office/quality";
import { readGpuName } from "@/lib/office/webgl";
import type { SceneTheme } from "@/lib/office/engine/materials";

/** The current time, refreshed every `intervalMs` (finished runs fade back to idle by it). */
export function useNow(intervalMs: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

const subscribeTheme = (notify: () => void) => {
  const observer = new MutationObserver(notify);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => observer.disconnect();
};
const readTheme = (): SceneTheme =>
  document.documentElement.classList.contains("dark") ? "dark" : "light";

/** The console theme (the `dark` class on the root), live. */
export function useSceneTheme(): SceneTheme {
  return useSyncExternalStore(subscribeTheme, readTheme, () => "light");
}

export type OfficeQuality = {
  /** What the person picked (`auto` follows the machine). */
  choice: QualityChoice;
  /** The level the scene renders at. */
  level: QualityLevel;
  setChoice: (choice: QualityChoice) => void;
  /** The automatic mode found the frame rate too low and lowered the level. */
  adapt: (level: QualityLevel) => void;
};

/** Quality choice (kept in localStorage) and the level it resolves to (CA13). */
export function useOfficeQuality(): OfficeQuality {
  const [choice, setChoiceState] = useState<QualityChoice>(() =>
    readQualityChoice(
      typeof localStorage === "undefined" ? null : localStorage,
    ),
  );
  const [detected] = useState<QualityLevel>(() =>
    detectQuality(readMachineInfo(readGpuName())),
  );
  const [adapted, setAdapted] = useState<QualityLevel | null>(null);

  const setChoice = useCallback((next: QualityChoice) => {
    setChoiceState(next);
    setAdapted(null);
    writeQualityChoice(
      typeof localStorage === "undefined" ? null : localStorage,
      next,
    );
  }, []);

  const level: QualityLevel =
    choice === "auto" ? (adapted ?? detected) : choice;
  return { choice, level, setChoice, adapt: setAdapted };
}
