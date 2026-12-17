import type { ReactElement, ReactNode } from "react";
import { useApp } from "../../app";
import { GLYPH_BUTTON } from "../world/classes";
import { Glyph } from "../world/Glyph";
import { MomentChip, SceneNotices } from "../world/overlays/Notices";
import { TopBar } from "../world/TopBar";
import { ListenGlyph } from "../world/listen/ListenControls";
import { isPlaybackActive } from "./playback";
import { useShell } from "./ShellContext";

export interface SceneTopBarProps {
  /** Location label (display serif). Plain text: the scene owns its h1. */
  title: string;
  /** Extra glyph buttons before "Stop sound", the map and settings. */
  children?: ReactNode;
  /** Show "Stop sound" while anything plays (default true; a scene with its own prominent Stop turns it off). */
  stop?: boolean;
}

/**
 * The quiet top bar of every non-Explore scene: the explicit back control (to the previous place), the location
 * label, "Stop sound" while anything plays (so Stop is always one tap away without a floating bar covering the
 * scene), the map glyph and the settings glyph, followed by the scene notices. No tab bar.
 */
export function SceneTopBar({
  title,
  children,
  stop = true,
}: SceneTopBarProps): ReactElement {
  const { state, actions } = useApp();
  const shell = useShell();
  const playing = stop && isPlaybackActive(state);
  return (
    <>
      <TopBar
        title={title}
        back={
          shell.back
            ? { label: shell.back.label, onClick: shell.back.onBack }
            : undefined
        }
        destinations={shell.destinations}
        onOpenSettings={shell.openSettings}
        notices={shell.notices ? <SceneNotices /> : undefined}
        moment={shell.notices ? <MomentChip /> : undefined}
        listening={<ListenGlyph />}
      >
        {children}
        {playing ? (
          <button
            type="button"
            className={GLYPH_BUTTON}
            aria-label="Stop sound"
            title="Stop sound"
            onClick={actions.stop}
            data-testid="topbar-stop"
          >
            <Glyph name="stop" />
          </button>
        ) : null}
      </TopBar>
    </>
  );
}
