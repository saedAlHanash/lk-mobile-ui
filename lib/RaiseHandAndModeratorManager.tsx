'use client';

import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRoomContext } from '@livekit/components-react';
import { RoomEvent } from 'livekit-client';

/**
 * Checks if a participant has a moderator/admin role in their metadata.
 * Supports multiple formats to be highly robust and compatible with
 * whatever token generation logic the server uses.
 */
export function isParticipantModerator(participant: any): boolean {
  if (!participant?.metadata) return false;

  // 1. Try to parse as JSON
  try {
    const data = JSON.parse(participant.metadata);
    if (
      data &&
      (data.role === 'admin' ||
        data.role === 'moderator' ||
        data.isModerator === true ||
        data.isAdmin === true ||
        data.is_admin === true ||
        data.is_moderator === true)
    ) {
      return true;
    }
  } catch (e) {
    // Not JSON, continue with string-based checks
  }

  // 2. Fall back to direct case-insensitive string checks
  const metaStr = participant.metadata.toLowerCase();
  return (
    metaStr.includes('admin') ||
    metaStr.includes('moderator') ||
    metaStr.includes('owner') ||
    metaStr.includes('host')
  );
}

/**
 * Generates beautiful chime tones programmatically in the browser using the Web Audio API.
 * This guarantees the notification sounds play instantly and work offline or without
 * downloading any external .mp3 assets.
 */
function playSynthSound(type: 'join' | 'leave' | 'raise-hand') {
  try {
    const audioCtx = new (window.AudioContext || (window as any).webkitAudioContext)();
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.connect(gain);
    gain.connect(audioCtx.destination);

    const now = audioCtx.currentTime;

    if (type === 'join') {
      // Ascending double-tone chime (Cheerful)
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now); // C5
      osc.frequency.setValueAtTime(659.25, now + 0.12); // E5
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.05);
      gain.gain.setValueAtTime(0.12, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.45);
    } else if (type === 'leave') {
      // Descending double-tone chime (Soft)
      osc.type = 'sine';
      osc.frequency.setValueAtTime(659.25, now); // E5
      osc.frequency.setValueAtTime(523.25, now + 0.12); // C5
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.05);
      gain.gain.setValueAtTime(0.12, now + 0.12);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      osc.start(now);
      osc.stop(now + 0.45);
    } else if (type === 'raise-hand') {
      // Sweet popping bubble ping
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(587.33, now); // D5
      osc.frequency.exponentialRampToValueAtTime(880.0, now + 0.14); // A5
      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.15, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.35);
      osc.start(now);
      osc.stop(now + 0.35);
    }
  } catch (e) {
    console.warn('Web Audio synthesis not supported or blocked by browser policy:', e);
  }
}

/**
 * Main audio notification manager.
 * Attempts to play custom .mp3 files placed in Next.js public directory:
 * - /public/sounds/join.mp3
 * - /public/sounds/leave.mp3
 * - /public/sounds/raise-hand.mp3
 * Falls back automatically to our beautiful browser audio synthesizer if files are missing.
 */
export function playSound(type: 'join' | 'leave' | 'raise-hand') {
  const customAudioSources = {
    join: '/sounds/join.mp3',
    leave: '/sounds/leave.mp3',
    'raise-hand': '/sounds/raise-hand.mp3',
  };

  const audio = new Audio(customAudioSources[type]);
  audio.volume = 0.35;
  audio
    .play()
    .then(() => {
      // Custom file played successfully!
    })
    .catch(() => {
      // Custom file not found or browser blocked autoplay; fall back to Web Audio synth
      playSynthSound(type);
    });
}

export function RaiseHandAndModeratorManager() {
  const room = useRoomContext();
  const [raisedHands, setRaisedHands] = useState<{ [identity: string]: boolean }>({});
  const [tiles, setTiles] = useState<Array<{ element: HTMLElement; participant: any }>>([]);
  const [targetBar, setTargetBar] = useState<HTMLElement | null>(null);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [hasLayoutPicker, setHasLayoutPicker] = useState(false);
  const [currentLayout, setCurrentLayout] = useState('adaptive');

  // Monitor DOM for layout picker
  useEffect(() => {
    const checkLayoutPicker = () => {
      const select = document.querySelector<HTMLSelectElement>('.lk-layout-picker select');
      if (select) {
        setHasLayoutPicker(true);
        setCurrentLayout(select.value);
      } else {
        setHasLayoutPicker(false);
      }
    };
    checkLayoutPicker();
    const interval = window.setInterval(checkLayoutPicker, 1000);
    return () => window.clearInterval(interval);
  }, []);

  // 1. Detect `.lk-control-bar` for button portal injection
  useEffect(() => {
    const sync = () => setTargetBar(document.querySelector<HTMLElement>('.lk-control-bar'));
    sync();
    const timer = window.setInterval(sync, 400);
    return () => window.clearInterval(timer);
  }, []);

  // 2. Setup WebRTC Data Channel Event Listeners
  useEffect(() => {
    if (!room) return;

    const handleDataReceived = (payload: Uint8Array, participant?: any) => {
      try {
        const decoder = new TextDecoder();
        const text = decoder.decode(payload);
        const data = JSON.parse(text);

        if (data.type === 'hand-raised') {
          // If the sender is a moderator, they can change the hand state of anyone
          const isSenderModerator = participant ? isParticipantModerator(participant) : false;
          const identity = (isSenderModerator && data.identity) ? data.identity : (participant?.identity || data.identity);
          if (identity) {
            const wasRaised = !!raisedHands[identity];
            const isNowRaised = !!data.raised;

            setRaisedHands((prev) => ({
              ...prev,
              [identity]: isNowRaised,
            }));

            // Play raise-hand tone only if the state changed from lowered to raised
            if (!wasRaised && isNowRaised) {
              playSound('raise-hand');
            }
          }
        } else if (data.type === 'request-hand-states') {
          // If our hand is raised, reply to the newly joined peer
          const localHand = raisedHands[room.localParticipant.identity];
          if (localHand) {
            const encoder = new TextEncoder();
            const reply = encoder.encode(
              JSON.stringify({
                type: 'hand-raised',
                identity: room.localParticipant.identity,
                raised: true,
              }),
            );
            room.localParticipant.publishData(reply, {
              reliable: true,
              destinationIdentities: participant ? [participant.identity] : [],
            });
          }
        }
      } catch (e) {
        // Silently skip if data packet isn't hand-raised related
      }
    };

    room.on(RoomEvent.DataReceived, handleDataReceived);
    return () => {
      room.off(RoomEvent.DataReceived, handleDataReceived);
    };
  }, [room, raisedHands]);

  // 3. Monitor participants joining and leaving to play sound notifications
  useEffect(() => {
    if (!room) return;

    const handleParticipantConnected = (participant: any) => {
      playSound('join');
    };

    const handleParticipantDisconnected = (participant: any) => {
      playSound('leave');
      setRaisedHands((prev) => {
        const next = { ...prev };
        delete next[participant.identity];
        return next;
      });
    };

    room.on(RoomEvent.ParticipantConnected, handleParticipantConnected);
    room.on(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);

    return () => {
      room.off(RoomEvent.ParticipantConnected, handleParticipantConnected);
      room.off(RoomEvent.ParticipantDisconnected, handleParticipantDisconnected);
    };
  }, [room]);

  // 3.5. Monitor local participant disconnection to redirect
  useEffect(() => {
    if (!room) return;

    const handleDisconnected = () => {
      // Direct Web Page Redirection
      window.location.href = '/disconnected';
    };

    room.on(RoomEvent.Disconnected, handleDisconnected);
    return () => {
      room.off(RoomEvent.Disconnected, handleDisconnected);
    };
  }, [room]);

  // 4. Request current hand states from all connected peers when local user joins
  useEffect(() => {
    if (!room) return;

    const timer = setTimeout(() => {
      try {
        const encoder = new TextEncoder();
        const msg = encoder.encode(JSON.stringify({ type: 'request-hand-states' }));
        room.localParticipant.publishData(msg, { reliable: true });
      } catch (e) {
        console.error('Failed to request hand-raised states', e);
      }
    }, 1500); // 1.5 seconds delay to allow connections to stabilize

    return () => clearTimeout(timer);
  }, [room]);

  // 5. Scans the DOM and matches `.lk-participant-tile` elements with active LiveKit participant objects
  useEffect(() => {
    if (!room) return;

    const updateTiles = () => {
      const tileElements = Array.from(
        document.querySelectorAll<HTMLElement>('.lk-participant-tile'),
      );
      const mapped: Array<{ element: HTMLElement; participant: any }> = [];

      // Combine local participant and remote participants
      const allParticipants = [
        room.localParticipant,
        ...Array.from(room.remoteParticipants.values()),
      ];

      tileElements.forEach((el) => {
        const nameEl = el.querySelector('.lk-participant-name');
        if (!nameEl) return;

        const displayedText = nameEl.textContent?.trim() || '';

        // Find participant whose identity or name matches the tile text
        const matchedParticipant = allParticipants.find((p) => {
          const identityClean = p.identity.split('__')[0];
          const nameClean = p.name || '';
          return (
            displayedText === p.identity ||
            displayedText === identityClean ||
            displayedText === nameClean ||
            displayedText === p.name
          );
        });

        if (matchedParticipant) {
          mapped.push({ element: el, participant: matchedParticipant });
        }
      });

      setTiles(mapped);
    };

    updateTiles();
    const interval = setInterval(updateTiles, 500);
    return () => clearInterval(interval);
  }, [room, raisedHands]);

  // 6. Auto-lower local participant's hand after 5 seconds
  useEffect(() => {
    if (!room) return;
    const localIdentity = room.localParticipant.identity;
    const isHandRaised = !!raisedHands[localIdentity];

    if (isHandRaised) {
      const timer = setTimeout(() => {
        // Lower hand locally
        setRaisedHands((prev) => ({
          ...prev,
          [localIdentity]: false,
        }));

        // Broadcast lowered state to the room
        try {
          const encoder = new TextEncoder();
          const data = encoder.encode(
            JSON.stringify({
              type: 'hand-raised',
              identity: localIdentity,
              raised: false,
            }),
          );
          room.localParticipant.publishData(data, { reliable: true });
        } catch (e) {
          console.error('Failed to auto-lower hand and publish state', e);
        }
      }, 5000); // 5 seconds

      return () => clearTimeout(timer);
    }
  }, [room, raisedHands]);

  // Toggle local user's hand raise and broadcast to room
  const toggleHand = () => {
    if (!room) return;

    const localIdentity = room.localParticipant.identity;
    const nextState = !raisedHands[localIdentity];

    // 1. Update local state
    setRaisedHands((prev) => ({
      ...prev,
      [localIdentity]: nextState,
    }));

    // 2. Play sound locally for interactive feedback
    if (nextState) {
      playSound('raise-hand');
    }

    // 3. Broadcast via Data Channel
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(
        JSON.stringify({
          type: 'hand-raised',
          identity: localIdentity,
          raised: nextState,
        }),
      );
      room.localParticipant.publishData(data, { reliable: true });
    } catch (e) {
      console.error('Failed to publish hand raised state', e);
    }
  };

  // Allow moderator to lower another participant's hand
  const lowerParticipantHand = (targetIdentity: string) => {
    if (!room) return;

    // 1. Update local state
    setRaisedHands((prev) => ({
      ...prev,
      [targetIdentity]: false,
    }));

    // 2. Broadcast via Data Channel
    try {
      const encoder = new TextEncoder();
      const data = encoder.encode(
        JSON.stringify({
          type: 'hand-raised',
          identity: targetIdentity,
          raised: false,
        }),
      );
      room.localParticipant.publishData(data, { reliable: true });
    } catch (e) {
      console.error('Failed to publish lower hand state', e);
    }
  };

  const triggerLayoutChange = (mode: string) => {
    const select = document.querySelector<HTMLSelectElement>('.lk-layout-picker select');
    if (select) {
      select.value = mode;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      setCurrentLayout(mode);
    }
  };

  const cycleLayout = () => {
    const select = document.querySelector<HTMLSelectElement>('.lk-layout-picker select');
    if (select) {
      const options = Array.from(select.options).map((opt) => opt.value);
      const currentIndex = options.indexOf(select.value);
      const nextIndex = (currentIndex + 1) % options.length;
      const nextLayout = options[nextIndex];
      triggerLayoutChange(nextLayout);
    }
  };

  const triggerChat = () => {
    const btn = document.querySelector<HTMLElement>('.lk-chat-toggle');
    if (btn) btn.click();
    setIsMoreMenuOpen(false);
  };

  const triggerRaiseHand = () => {
    toggleHand();
    setIsMoreMenuOpen(false);
  };

  if (!room) return null;

  const isLocalModerator = isParticipantModerator(room.localParticipant);
  const isLocalHandRaised = !!raisedHands[room.localParticipant.identity];

  return (
    <>
      {/* 1. Portal for Control Bar Button */}
      {targetBar &&
        createPortal(
          <button
            className={`lk-button lk-raise-hand-btn ${isLocalHandRaised ? 'active' : ''}`}
            onClick={toggleHand}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '6px',
              backgroundColor: isLocalHandRaised ? '#f59e0b' : 'rgba(255, 255, 255, 0.1)',
              color: isLocalHandRaised ? '#111827' : '#ffffff',
              fontWeight: 'bold',
              transition: 'all 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
              border: isLocalHandRaised
                ? '1px solid #d97706'
                : '1px solid rgba(255, 255, 255, 0.15)',
              boxShadow: isLocalHandRaised
                ? '0 0 12px rgba(245, 158, 11, 0.35)'
                : '0 2px 4px rgba(0, 0, 0, 0.1)',
            }}
            title={isLocalHandRaised ? 'Lower Hand' : 'Raise Hand'}
          >
            <span style={{ fontSize: '1.15rem' }}>✋</span>
            <span className="lk-btn-label">
              {isLocalHandRaised ? 'Lower Hand' : 'Raise Hand'}
            </span>
          </button>,
          targetBar,
        )}

      {/* 1.5. Portal for More Button on Mobile */}
      {targetBar &&
        createPortal(
          <button
            className={`lk-button lk-more-menu-btn ${isMoreMenuOpen ? 'active' : ''}`}
            onClick={() => setIsMoreMenuOpen(!isMoreMenuOpen)}
            style={{
              display: 'none', // Shown only on mobile via CSS
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: isMoreMenuOpen ? 'rgba(255, 255, 255, 0.2)' : 'rgba(255, 255, 255, 0.1)',
              color: '#ffffff',
              border: '1px solid rgba(255, 255, 255, 0.15)',
              borderRadius: '8px',
              width: '40px',
              height: '40px',
              minWidth: '40px',
              minHeight: '40px',
              fontSize: '1.2rem',
              cursor: 'pointer',
              transition: 'all 0.25s ease',
            }}
            title="المزيد"
          >
            ⋮
          </button>,
          targetBar,
        )}

      {/* 2. Portals for Participant Tile Overlays */}
      {tiles.map(({ element, participant }) => {
        const isModerator = isParticipantModerator(participant);
        const isHandRaised = !!raisedHands[participant.identity];

        if (!isModerator && !isHandRaised) return null;

        return createPortal(
          <div
            className="lk-custom-tile-overlay"
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              pointerEvents: 'none',
              zIndex: 10,
              borderRadius: 'inherit',
              border: isHandRaised ? '3px solid #f59e0b' : 'none',
              boxSizing: 'border-box',
              transition: 'border 0.25s cubic-bezier(0.4, 0, 0.2, 1)',
            }}
          >
            {/* Moderator Badge */}
            {isModerator && (
              <div
                className="lk-moderator-badge"
                style={{
                  position: 'absolute',
                  top: '8px',
                  left: '8px',
                  backgroundColor: 'rgba(212, 175, 55, 0.95)', // Premium HSL tailored gold
                  color: '#111827',
                  width: '28px',
                  height: '28px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '0.9rem',
                  fontWeight: 'bold',
                  pointerEvents: 'auto',
                  boxShadow: '0 4px 8px rgba(0, 0, 0, 0.35)',
                  backdropFilter: 'blur(6px)',
                  animation: 'pulse-glow 2s infinite ease-in-out',
                }}
                title="Room Moderator"
              >
                <span style={{ transform: 'scale(1.1)' }}>👑</span>
              </div>
            )}

            {/* Hand Raised Badge */}
            {isHandRaised && (
              <div
                className="lk-hand-raised-badge"
                style={{
                  position: 'absolute',
                  top: '8px',
                  right: '8px',
                  backgroundColor: '#f59e0b', // Google Meet orange/yellow
                  color: '#ffffff',
                  width: '28px',
                  height: '28px',
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: '1rem',
                  pointerEvents: 'auto',
                  boxShadow: '0 4px 12px rgba(245, 158, 11, 0.45)',
                  animation: 'bounce-in 0.45s cubic-bezier(0.175, 0.885, 0.32, 1.275) forwards',
                  cursor: isLocalModerator ? 'pointer' : 'default',
                }}
                title={isLocalModerator ? 'إنزال اليد' : 'Hand Raised'}
                onClick={() => {
                  if (isLocalModerator) {
                    lowerParticipantHand(participant.identity);
                  }
                }}
              >
                ✋
              </div>
            )}
          </div>,
          element,
        );
      })}

      {/* More Options Popup Menu */}
      {isMoreMenuOpen && (
        <div
          className="lk-more-menu-overlay"
          onClick={() => setIsMoreMenuOpen(false)}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.5)',
            backdropFilter: 'blur(5px)',
            zIndex: 999999,
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'center',
          }}
        >
          <div
            className="lk-more-menu-sheet"
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#1a1a1f',
              borderTopLeftRadius: '24px',
              borderTopRightRadius: '24px',
              border: '1px solid rgba(255, 255, 255, 0.08)',
              borderBottom: 'none',
              width: '100%',
              maxWidth: '480px',
              padding: '20px 24px calc(24px + env(safe-area-inset-bottom))',
              boxShadow: '0 -10px 40px rgba(0, 0, 0, 0.6)',
              animation: 'slide-up 0.28s cubic-bezier(0.16, 1, 0.3, 1) forwards',
              display: 'flex',
              flexDirection: 'column',
              gap: '16px',
            }}
          >
            {/* Grab handle */}
            <div
              style={{
                width: '36px',
                height: '4px',
                backgroundColor: 'rgba(255, 255, 255, 0.15)',
                borderRadius: '2px',
                alignSelf: 'center',
                marginBottom: '4px',
              }}
            />

            <h3 style={{ margin: '0', fontSize: '1.05rem', color: '#fff', textAlign: 'center', fontWeight: 600 }}>
              خيارات إضافية
            </h3>

            {/* Grid of options */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '12px', marginTop: '8px' }}>
              {/* Option 1: Raise Hand */}
              <button
                onClick={triggerRaiseHand}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  background: isLocalHandRaised ? 'rgba(245, 158, 11, 0.15)' : 'rgba(255, 255, 255, 0.03)',
                  border: isLocalHandRaised ? '1px solid #f59e0b' : '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '16px',
                  padding: '16px 8px',
                  color: isLocalHandRaised ? '#f59e0b' : '#fff',
                  fontWeight: '600',
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
              >
                <img src="/images/hand.svg" alt="Raise Hand" className="more-menu-icon" />
                <span>{isLocalHandRaised ? 'إنزال اليد' : 'رفع اليد'}</span>
              </button>

              {/* Option 2: Chat */}
              <button
                onClick={triggerChat}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: '8px',
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.06)',
                  borderRadius: '16px',
                  padding: '16px 8px',
                  color: '#fff',
                  fontWeight: '600',
                  fontSize: '0.85rem',
                  cursor: 'pointer',
                  transition: 'all 0.2s ease',
                }}
              >
                <img src="/images/chat.svg" alt="Chat" className="more-menu-icon" />
                <span>الدردشة</span>
              </button>

              {/* Option 3: Cycle Layout (if available) */}
              {hasLayoutPicker && (
                <button
                  onClick={cycleLayout}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: '8px',
                    background: 'rgba(255, 255, 255, 0.03)',
                    border: '1px solid rgba(255, 255, 255, 0.06)',
                    borderRadius: '16px',
                    padding: '16px 8px',
                    color: '#fff',
                    fontWeight: '600',
                    fontSize: '0.85rem',
                    cursor: 'pointer',
                    transition: 'all 0.2s ease',
                  }}
                >
                  <img src="/images/grid.svg" alt="Layout" className="more-menu-icon" />
                  <span>تبديل العرض</span>
                </button>
              )}
            </div>

            {/* Layout selector inline dropdown */}
            {hasLayoutPicker && (
              <div
                style={{
                  marginTop: '4px',
                  padding: '14px 16px',
                  background: 'rgba(255, 255, 255, 0.02)',
                  borderRadius: '16px',
                  border: '1px solid rgba(255, 255, 255, 0.04)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', direction: 'rtl' }}>
                  <span style={{ fontSize: '0.85rem', color: 'rgba(255, 255, 255, 0.5)', fontWeight: 500 }}>تخطيط الشاشة:</span>
                  <select
                    value={currentLayout}
                    onChange={(e) => triggerLayoutChange(e.target.value)}
                    style={{
                      background: '#24242b',
                      color: '#fff',
                      border: '1px solid rgba(255, 255, 255, 0.1)',
                      borderRadius: '10px',
                      padding: '8px 14px',
                      fontSize: '0.85rem',
                      outline: 'none',
                      cursor: 'pointer',
                    }}
                  >
                    <option value="adaptive">الافتراضي (Adaptive)</option>
                    <option value="grid-scroll">شبكة (Grid)</option>
                    <option value="single-column-scroll">قائمة (Scroll)</option>
                  </select>
                </div>
              </div>
            )}

            <button
              onClick={() => setIsMoreMenuOpen(false)}
              style={{
                marginTop: '8px',
                padding: '14px',
                background: 'rgba(255, 255, 255, 0.06)',
                border: 'none',
                borderRadius: '16px',
                color: '#fff',
                fontWeight: '600',
                fontSize: '0.9rem',
                cursor: 'pointer',
                transition: 'background 0.2s',
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.06)'}
            >
              إغلاق
            </button>
          </div>
        </div>
      )}

      {/* Global CSS for animations and responsive hiding + hiding Settings Button completely */}
      <style jsx global>{`
        /* Complete Settings Button Removal Rule */
        .lk-settings-toggle,
        .lk-settings-menu-toggle,
        .lk-settings-btn,
        button[aria-label="Settings"],
        button[title="Settings"] {
          display: none !important;
        }

        @keyframes pulse-glow {
          0%,
          100% {
            box-shadow: 0 0 6px rgba(212, 175, 55, 0.45);
          }
          50% {
            box-shadow: 0 0 12px rgba(212, 175, 55, 0.85);
          }
        }
        @keyframes bounce-in {
          0% {
            transform: scale(0.3);
            opacity: 0;
          }
          50% {
            transform: scale(1.15);
          }
          100% {
            transform: scale(1);
            opacity: 1;
          }
        }
        @keyframes slide-up {
          from {
            transform: translateY(100%);
          }
          to {
            transform: translateY(0);
          }
        }

        /* Mobile specific style for the control bar buttons and fixed layout */
        @media (max-width: 700px) {
          .lk-control-bar,
          .lk-custom-bottom-bar .lk-control-bar {
            overflow-x: visible !important;
            overflow-y: visible !important;
            flex-wrap: nowrap !important;
            justify-content: center !important;
            gap: 8px !important;
            width: 100% !important;
            padding: 4px 0 !important;
          }

          .lk-control-bar > *,
          .lk-custom-bottom-bar .lk-control-bar > * {
            flex: 0 1 auto !important;
          }

          /* Hide Chat, Layout picker, and Raise Hand button from the main bar on mobile */
          .lk-control-bar .lk-chat-toggle,
          .lk-control-bar .lk-layout-in-controlbar,
          .lk-control-bar .lk-raise-hand-btn {
            display: none !important;
          }

          /* Show the More button on mobile */
          .lk-more-menu-btn {
            display: flex !important;
          }

          /* Hide labels on all buttons in the control bar to save horizontal space on mobile */
          .lk-control-bar .lk-button span:not([class*="icon"]):not([class*="svg"]),
          .lk-control-bar .lk-button .lk-btn-label,
          .lk-disconnect-btn span {
            display: none !important;
          }

          /* Keep buttons layout and padding clean, let them retain their natural rectangular shape */
          .lk-control-bar .lk-button,
          .lk-custom-bottom-bar .lk-control-bar .lk-button {
            padding: 8px 10px !important;
            height: 40px !important;
            min-height: 40px !important;
            font-size: 0.95rem !important;
          }

          /* Style the Disconnect button to be compact on mobile */
          .lk-disconnect-btn,
          .lk-control-bar button[class*="disconnect"] {
            width: 40px !important;
            height: 40px !important;
            min-width: 40px !important;
            min-height: 40px !important;
            border-radius: 8px !important;
            padding: 0 !important;
            display: flex !important;
            justify-content: center !important;
            align-items: center !important;
          }

          /* Style the device selection menu as a beautiful bottom sheet / dialog on mobile */
          .lk-device-menu {
            position: fixed !important;
            top: 50% !important;
            left: 50% !important;
            transform: translate(-50%, -50%) !important;
            width: 85% !important;
            max-width: 340px !important;
            max-height: 60vh !important;
            overflow-y: auto !important;
            z-index: 99999 !important;
            box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.5), 0 10px 10px -5px rgba(0, 0, 0, 0.4) !important;
            border-radius: 16px !important;
            background-color: #1e1e24 !important;
            border: 1px solid rgba(255, 255, 255, 0.15) !important;
            padding: 12px !important;
            display: flex !important;
            flex-direction: column !important;
            gap: 8px !important;
          }

          .lk-device-menu li {
            list-style: none !important;
            width: 100% !important;
          }

          .lk-device-menu button {
            width: 100% !important;
            padding: 12px 16px !important;
            border-radius: 8px !important;
            text-align: left !important;
            background: rgba(255, 255, 255, 0.05) !important;
            color: white !important;
            border: none !important;
            font-size: 0.95rem !important;
            transition: background 0.2s ease !important;
          }

          .lk-device-menu button:hover,
          .lk-device-menu button:active {
            background: rgba(255, 255, 255, 0.15) !important;
          }
          .more-menu-icon { width: 28px; height: 28px; object-fit: contain; filter: brightness(0) invert(1); }
          .lk-device-menu button[aria-selected="true"] {
            background: var(--lk-accent-bg, #0090ff) !important;
            color: white !important;
          }
        }
      `}</style>
    </>
  );
}
