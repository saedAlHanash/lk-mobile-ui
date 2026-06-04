'use client';

import {
  ControlBar,
  formatChatMessageLinks,
  LayoutContextProvider,
  ParticipantTile,
  RoomAudioRenderer,
  RoomContext,
  TrackLoop,
  VideoConference,
  useTracks,
} from '@livekit/components-react';
import { createPortal } from 'react-dom';
import {
  ExternalE2EEKeyProvider,
  LogLevel,
  Room,
  RoomConnectOptions,
  RoomOptions,
  Track,
  VideoPresets,
  type VideoCodec,
} from 'livekit-client';
import { DebugMode } from '@/lib/Debug';
import { useEffect, useMemo, useState } from 'react';
import { KeyboardShortcuts } from '@/lib/KeyboardShortcuts';
import { SettingsMenu } from '@/lib/SettingsMenu';
import { useSetupE2EE } from '@/lib/useSetupE2EE';
import { useLowCPUOptimizer } from '@/lib/usePerfomanceOptimiser';
import { RaiseHandAndModeratorManager } from '@/lib/RaiseHandAndModeratorManager';

type LayoutMode = 'adaptive' | 'single-column-scroll' | 'grid-scroll';

function LayoutModeControl(props: {
  mode: LayoutMode;
  onModeChange: (mode: LayoutMode) => void;
}) {
  return (
    <section className="lk-button-group lk-layout-picker">
      <span className="lk-button lk-layout-picker-label">Layout</span>
      <div className="lk-button-group-menu lk-layout-picker-menu">
        <select
          className="lk-button lk-layout-picker-select"
          aria-label="Participant layout mode"
          value={props.mode}
          onChange={(event) => props.onModeChange(event.target.value as LayoutMode)}
        >
          <option value="adaptive">Default</option>
          <option value="grid-scroll">Grid</option>
          <option value="single-column-scroll">Scroll</option>
        </select>
      </div>
    </section>
  );
}

function LayoutControlInBar(props: {
  mode: LayoutMode;
  onModeChange: (mode: LayoutMode) => void;
}) {
  const [targetBar, setTargetBar] = useState<HTMLElement | null>(null);

  useEffect(() => {
    const sync = () => setTargetBar(document.querySelector<HTMLElement>('.lk-control-bar'));
    sync();
    const timer = window.setInterval(sync, 350);
    return () => window.clearInterval(timer);
  }, []);

  if (!targetBar) return null;
  return createPortal(
    <div className="lk-layout-in-controlbar">
      <LayoutModeControl mode={props.mode} onModeChange={props.onModeChange} />
    </div>,
    targetBar,
  );
}

function CustomParticipantsConference(props: {
  layoutMode: LayoutMode;
  onLayoutModeChange: (mode: LayoutMode) => void;
}) {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const participantCount = tracks.length;

  return (
    <div className="lk-custom-conference">
      <div
        className="lk-custom-stage"
        data-layout-mode={props.layoutMode}
        data-participant-count={participantCount}
      >
        <TrackLoop tracks={tracks}>
          <ParticipantTile />
        </TrackLoop>
      </div>

      <RoomAudioRenderer />

      <LayoutContextProvider>
        <div className="lk-custom-bottom-bar">
          <ControlBar controls={{ chat: true, settings: false }} />
        </div>
      </LayoutContextProvider>
    </div>
  );
}

export function VideoConferenceClientImpl(props: {
  liveKitUrl: string;
  token: string;
  codec: VideoCodec | undefined;
  singlePeerConnection: boolean | undefined;
}) {
  const keyProvider = useMemo(() => new ExternalE2EEKeyProvider(), []);
  const { worker, e2eePassphrase } = useSetupE2EE();
  const e2eeEnabled = !!(e2eePassphrase && worker);
  const [layoutMode, setLayoutMode] = useState<LayoutMode>('adaptive');
  const [e2eeSetupComplete, setE2eeSetupComplete] = useState(false);

  const roomOptions = useMemo((): RoomOptions => {
    return {
      publishDefaults: {
        videoSimulcastLayers: [VideoPresets.h540, VideoPresets.h216],
        red: !e2eeEnabled,
        videoCodec: props.codec,
      },
      adaptiveStream: { pixelDensity: 'screen' },
      dynacast: true,
      e2ee: e2eeEnabled
        ? {
            keyProvider,
            worker,
          }
        : undefined,
      singlePeerConnection: props.singlePeerConnection,
    };
  }, [e2eeEnabled, props.codec, keyProvider, worker, props.singlePeerConnection]);

  // Create room object exactly once on mount, just like in PageClientImpl.tsx
  const room = useMemo(() => new Room(roomOptions), []);

  const connectOptions = useMemo((): RoomConnectOptions => {
    return {
      autoSubscribe: true,
    };
  }, []);

  useEffect(() => {
    if (e2eeEnabled) {
      keyProvider.setKey(e2eePassphrase).then(() => {
        room.setE2EEEnabled(true).then(() => {
          setE2eeSetupComplete(true);
        });
      });
    } else {
      setE2eeSetupComplete(true);
    }
  }, [e2eeEnabled, e2eePassphrase, keyProvider, room]);

  useEffect(() => {
    if (e2eeSetupComplete) {
      room.connect(props.liveKitUrl, props.token, connectOptions).catch((error) => {
        console.error(error);
      });
      room.localParticipant.enableCameraAndMicrophone().catch((error) => {
        console.error(error);
      });
    }
  }, [room, props.liveKitUrl, props.token, connectOptions, e2eeSetupComplete]);

  useLowCPUOptimizer(room);

  return (
    <div className={`lk-room-container lk-layout-mode-${layoutMode}`}>
      <RoomContext.Provider value={room}>
        <KeyboardShortcuts />
        <RaiseHandAndModeratorManager />

        {layoutMode === 'adaptive' ? (
          <VideoConference
            chatMessageFormatter={formatChatMessageLinks}
            SettingsComponent={SettingsMenu}
          />
        ) : (
          <CustomParticipantsConference
            layoutMode={layoutMode}
            onLayoutModeChange={setLayoutMode}
          />
        )}
        <LayoutControlInBar mode={layoutMode} onModeChange={setLayoutMode} />

        <DebugMode logLevel={LogLevel.debug} />
      </RoomContext.Provider>

      <style jsx global>{`
        .lk-layout-picker-menu {
          padding: 0.25rem;
        }

        .lk-layout-picker-select {
          width: 100%;
          min-width: 9rem;
        }

        .lk-layout-in-controlbar {
          order: -1;
          display: none;
          align-items: center;
          margin-right: 0.4rem;
        }

        .lk-layout-in-controlbar .lk-layout-picker {
          margin: 0;
        }

        .lk-custom-conference {
          height: 100%;
          min-height: 0;
          display: flex;
          flex-direction: column;
        }

        .lk-custom-stage {
          flex: 1 1 auto;
          min-height: 0;
          overflow-y: auto;
          overflow-x: hidden;
          display: grid;
          gap: 0.6rem;
          align-content: start;
          padding: 0.5rem 0.5rem 0.25rem;
        }

        .lk-layout-mode-grid-scroll .lk-custom-stage {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }

        .lk-layout-mode-single-column-scroll .lk-custom-stage {
          grid-template-columns: minmax(0, 1fr);
        }

        .lk-custom-bottom-bar {
          display: flex;
          align-items: center;
          gap: 0.5rem;
          padding: 0.4rem 0.5rem calc(0.4rem + env(safe-area-inset-bottom));
          border-top: 1px solid rgba(255, 255, 255, 0.1);
          background: rgba(6, 8, 12, 0.94);
        }

        .lk-custom-bottom-bar .lk-control-bar {
          margin: 0 !important;
          flex: 1 1 auto;
          min-width: 0;
          overflow-x: auto;
          overflow-y: hidden;
          padding-bottom: 0;
          display: flex;
          gap: 0.25rem;
          align-items: center;
        }

        @media (max-width: 700px) {
          .lk-layout-in-controlbar {
            display: flex;
          }

          .lk-layout-picker-label {
            display: none;
          }

          .lk-layout-picker-select {
            min-width: 7.25rem;
          }

          .lk-custom-stage[data-participant-count='1'] {
            grid-template-columns: minmax(0, 1fr) !important;
          }

          .lk-custom-stage[data-participant-count='1'] .lk-participant-tile {
            height: calc(100vh - 9.5rem - env(safe-area-inset-bottom));
            min-height: 60vh;
          }

          .lk-custom-stage[data-participant-count='2'] {
            grid-template-columns: minmax(0, 1fr) !important;
          }

          .lk-custom-stage[data-participant-count='2'] .lk-participant-tile {
            height: calc((100vh - 10.5rem - env(safe-area-inset-bottom)) / 2);
            min-height: 35vh;
          }

          .lk-custom-stage[data-participant-count='3'],
          .lk-custom-stage[data-participant-count='4'],
          .lk-custom-stage[data-participant-count='5'],
          .lk-custom-stage[data-participant-count='6'],
          .lk-custom-stage[data-participant-count='7'],
          .lk-custom-stage[data-participant-count='8'],
          .lk-custom-stage[data-participant-count='9'] {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }

          .lk-custom-stage[data-participant-count='3'] .lk-participant-tile,
          .lk-custom-stage[data-participant-count='4'] .lk-participant-tile,
          .lk-custom-stage[data-participant-count='5'] .lk-participant-tile,
          .lk-custom-stage[data-participant-count='6'] .lk-participant-tile,
          .lk-custom-stage[data-participant-count='7'] .lk-participant-tile,
          .lk-custom-stage[data-participant-count='8'] .lk-participant-tile,
          .lk-custom-stage[data-participant-count='9'] .lk-participant-tile {
            height: 30vh;
            min-height: 11rem;
          }

          .lk-custom-stage[data-participant-count]:not([data-participant-count='1']):not(
              [data-participant-count='2']
            ) {
            grid-template-columns: repeat(2, minmax(0, 1fr)) !important;
          }

          .lk-custom-stage[data-participant-count]:not([data-participant-count='1']):not(
              [data-participant-count='2']
            ) .lk-participant-tile {
            height: 30vh;
            min-height: 11rem;
          }

          .lk-custom-bottom-bar {
            gap: 0.35rem;
          }

          .lk-custom-bottom-bar .lk-control-bar {
            flex-wrap: nowrap;
            overflow-x: auto;
            overflow-y: hidden;
            white-space: nowrap;
            justify-content: flex-start;
            -webkit-overflow-scrolling: touch;
          }

          .lk-custom-bottom-bar .lk-control-bar > * {
            flex: 0 0 auto;
          }

          .lk-control-bar {
            flex-wrap: nowrap;
            overflow-x: auto;
            overflow-y: hidden;
            white-space: nowrap;
            justify-content: flex-start;
            -webkit-overflow-scrolling: touch;
          }

          .lk-control-bar > * {
            flex: 0 0 auto;
          }

          .lk-layout-in-controlbar {
            flex: 0 0 auto;
            margin-right: 0.4rem;
          }
        }
      `}</style>
    </div>
  );
}
