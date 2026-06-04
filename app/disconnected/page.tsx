'use client';

import React, { useEffect, useState } from 'react';
import styles from '../../styles/Home.module.css';

export default function DisconnectedPage() {
  const [rating, setRating] = useState<number | null>(null);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    // 1. Post message to Flutter WebView channels when the page loads
    try {
      if ((window as any).LiveKitChannel) {
        (window as any).LiveKitChannel.postMessage('disconnected');
      }
      if ((window as any).flutter_inappwebview) {
        (window as any).flutter_inappwebview.callHandler('onDisconnect', 'disconnected');
      }
      // 2. Post message to parent window if inside an iframe
      if (window !== window.parent) {
        window.parent.postMessage({ event: 'meeting_disconnected', status: 'success' }, '*');
      }
    } catch (e) {
      console.warn('Failed to communicate with JS Channels or Parent window:', e);
    }
  }, []);

  return (
    <main
      data-lk-theme="default"
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        height: '100vh',
        backgroundColor: '#06080c',
        color: '#f3f4f6',
        fontFamily: 'Inter, system-ui, sans-serif',
        textAlign: 'center',
        padding: '20px',
      }}
    >
      <h1 style={{ fontSize: '2rem', fontWeight: 'bold', color: '#ffffff', margin: 0 }}>
        انتهى الاجتماع
      </h1>
    </main>
  );
}
