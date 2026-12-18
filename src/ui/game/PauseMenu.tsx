import { useState } from 'react';
import type { ReactElement, ReactNode } from 'react';
import { HEADPHONES_TIP, LISTENING_LABEL, useApp } from '../../app';
import { Sheet, cx } from '../components';
import { BRASS_BUTTON, QUIET_BUTTON } from '../world/classes';
import { Glyph } from '../world/Glyph';
import type { GlyphName } from '../world/Glyph';
import { LISTEN_PRIVACY, listeningStatusText } from '../world/listen/ListenControls';
import { OverlayOrnament } from '../world/overlays/OverlayOrnament';
import type { MapDestination } from '../shell/ShellContext';
import { CalibrationOverlay, useMicHandoff } from '../calibrate';

export interface PauseMenuProps {
  open: boolean;
  onClose: () => void;
  onMap: () => void;
  onWhere: () => void;
  onSettings: () => void;
  onTuner: () => void;
  /** Practice the current chord (or the aimed crossing); null when there is nothing to practice yet. */
  practice: { label: string; open: () => void } | null;
  /** The strings on screen (the full neck): shown or hidden. */
  neckOpen: boolean;
  onNeck: (open: boolean) => void;
  /** Other places (Library as the songbook, the phrase, experimental note practice). */
  destinations: MapDestination[];
  /** First run: the intro can be skipped from here too. */
  onSkipIntro?: () => void;
  /** G3: open Lumen's songbook (the saved songs, play-along, learned shapes). */
  onSongbook?: () => void;
}

const TILE =
  'flex min-h-12 w-full items-center gap-2.5 rounded-xl border border-brass/35 bg-night/60 px-3 py-2 text-left text-[15px] font-medium text-ivory ' +
  'hover:border-amber/70 hover:bg-ivory/5 aria-pressed:border-amber aria-pressed:bg-amber/15 disabled:cursor-not-allowed disabled:opacity-45';

function Tile({ glyph, children, ...rest }: { glyph: GlyphName; children: ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>): ReactElement {
  return (
    <button type="button" className={TILE} {...rest}>
      <Glyph name={glyph} className="size-5 text-amber" />
      <span className="min-w-0 flex-1">{children}</span>
    </button>
  );
}

/**
 * The game's pause menu (one small glyph in a corner opens it): everything that is not playing — the map, Where am I,
 * sound, listening (with its beta label, privacy line and the headphones tip), the tuner, the strings on screen,
 * practice, the songbook and the phrase, settings. A modal sheet: Escape or Resume returns to the world.
 */
export function PauseMenu(props: PauseMenuProps): ReactElement | null {
  const { state, actions } = useApp();
  const [listenOpen, setListenOpen] = useState(false);
  const [teachOpen, setTeachOpen] = useState(false); // ADR 0019: "Teach Harmonia your guitar"
  const mic = useMicHandoff();
  const l = state.listening;
  const status = listeningStatusText(l);
  const live = l.status === 'live';
  const locked = state.audio.status === 'locked';
  const muted = state.settings.muted;
  const then = (f: () => void) => () => {
    props.onClose();
    f();
  };
  const primary = live ? null : l.status === 'paused' ? 'Resume listening' : l.status === 'starting' ? null : 'Listen to my guitar';

  return (
    <>
    <Sheet open={props.open} title="Paused" onClose={props.onClose} tone="glass" ornament={<OverlayOrnament />}>
      <div className="flex flex-col gap-2 pb-2" data-testid="pause-menu">
        <button type="button" className={cx(BRASS_BUTTON, 'w-full text-base')} onClick={props.onClose}>
          <Glyph name="play" className="size-5" />
          Resume
        </button>
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
          <Tile glyph="map" onClick={then(props.onMap)}>
            Map
          </Tile>
          <Tile glyph="legend" onClick={then(props.onWhere)}>
            Where am I
          </Tile>
          {props.onSongbook ? (
            <Tile glyph="phrase" aria-haspopup="dialog" onClick={then(props.onSongbook)}>
              Songbook
            </Tile>
          ) : null}
          {locked ? (
            <Tile glyph="sound-on" onClick={then(() => void actions.enableSound())}>
              Enable sound
            </Tile>
          ) : (
            <Tile glyph={muted ? 'sound-off' : 'sound-on'} aria-pressed={muted} onClick={() => void actions.updateSettings({ muted: !muted })}>
              Mute sound
            </Tile>
          )}
          <Tile glyph={live ? 'listen' : 'listen-off'} aria-expanded={listenOpen} aria-controls="pause-listen" onClick={() => setListenOpen((o) => !o)}>
            <span className="sr-only">Listening: {status}</span>
            <span aria-hidden="true" className="flex flex-col leading-tight">
              Listening
              <span className="text-[12px] font-normal text-ivory-dim">{status}</span>
            </span>
          </Tile>
        </div>
        {listenOpen ? (
          <div id="pause-listen" className="flex flex-col gap-2 rounded-xl border border-brass/35 bg-night/70 p-3" data-testid="listen-menu">
            <p className="font-display text-lg leading-tight text-ivory">{status}</p>
            {primary ? (
              <button type="button" className={cx(BRASS_BUTTON, 'w-full')} onClick={then(() => void actions.startListening())}>
                <Glyph name="listen" className="size-5" />
                {primary}
              </button>
            ) : null}
            {live ? (
              <button type="button" className={cx(QUIET_BUTTON, 'w-full justify-start border border-brass/40')} onClick={then(actions.stopListening)}>
                <Glyph name="listen-off" className="size-5 text-amber" />
                Stop listening
              </button>
            ) : null}
            <p className="text-[13px] leading-snug text-ivory">
              <span className="mr-1 rounded-full border border-brass/60 px-1.5 text-[11px] font-bold tracking-wide text-amber-bright uppercase">Beta</span>
              {LISTENING_LABEL}
            </p>
            <p className="text-[12px] leading-snug text-ivory-dim">
              {LISTEN_PRIVACY} {HEADPHONES_TIP.replace('Tip: h', 'H')} The strings on screen always work too.
            </p>
          </div>
        ) : null}
        <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2">
          <Tile glyph="tuner" aria-haspopup="dialog" onClick={then(props.onTuner)}>
            Tune my guitar
          </Tile>
          <Tile glyph="practice" aria-pressed={props.neckOpen} onClick={then(() => props.onNeck(!props.neckOpen))}>
            Strings on screen
          </Tile>
          <Tile glyph="practice" aria-haspopup="dialog" disabled={!props.practice} onClick={props.practice ? then(props.practice.open) : undefined}>
            {props.practice?.label ?? 'Practice'}
          </Tile>
          {props.destinations
            .filter((d) => !d.current)
            .map((d) => (
              <Tile key={d.label} glyph={d.label === 'Library' ? 'legend' : d.dialog ? 'practice' : 'phrase'} aria-haspopup={d.dialog ? 'dialog' : undefined} onClick={then(d.onSelect)}>
                {d.label === 'Library' ? (
                  <>
                    Library<span aria-hidden="true" className="text-ivory-dim"> · songbook</span>
                  </>
                ) : (
                  d.label
                )}
              </Tile>
            ))}
          <Tile glyph="settings" aria-haspopup="dialog" onClick={then(props.onSettings)}>
            Settings
          </Tile>
          <Tile glyph="tuner" aria-haspopup="dialog" onClick={() => setTeachOpen(true)}>
            Teach Harmonia your guitar
          </Tile>
          {props.onSkipIntro ? (
            <Tile glyph="back" onClick={then(props.onSkipIntro)}>
              Skip intro
            </Tile>
          ) : null}
        </div>
      </div>
    </Sheet>
    <CalibrationOverlay open={teachOpen} onClose={() => setTeachOpen(false)} onMicStart={mic.onMicStart} onMicEnd={mic.onMicEnd} />
    </>
  );
}
