'use client';

import React, { useEffect } from 'react';
import styles from '../../styles/Home.module.css';

export default function DisconnectedPage() {
  useEffect(() => {
    // 1. Post message to Flutter WebView channels when the page loads
    try {
      if ((window as any).LiveKitChannel) {
        (window as any).LiveKitChannel.postMessage('disconnected');
      }
      if ((window as any).flutter_inappwebview) {
        (window as any).flutter_inappwebview.callHandler('onDisconnect', 'disconnected');
      }
    } catch (e) {
      console.warn('Failed to communicate with Flutter WebView via JS Channels:', e);
    }
  }, []);

  const handleClose = () => {
    try {
      window.close();
    } catch (e) {
      // Browser might block window.close() if not opened by JS, fallback to going home
      window.location.href = '/';
    }
  };

  return (
    <main
      className={styles.main}
      data-lk-theme="default"
      style={{
        display: 'flex',
        flexDirection: 'column',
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
      <div
        style={{
          backgroundColor: '#111827',
          padding: '40px 30px',
          borderRadius: '16px',
          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.5)',
          border: '1px solid rgba(255, 255, 255, 0.08)',
          maxWidth: '450px',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: '24px',
          animation: 'fade-in 0.6s ease-out',
        }}
      >
        {/* Red/Crimson Call Disconnected Icon */}
        <div
          style={{
            width: '72px',
            height: '72px',
            borderRadius: '50%',
            backgroundColor: 'rgba(239, 68, 68, 0.1)',
            border: '2px solid #ef4444',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: '2.5rem',
            color: '#ef4444',
            boxShadow: '0 0 15px rgba(239, 68, 68, 0.25)',
            animation: 'pulse-glow 2.5s infinite ease-in-out',
          }}
        >
          📞
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <h1 style={{ fontSize: '1.75rem', fontWeight: 'bold', color: '#ffffff', margin: 0 }}>
            تم الخروج من الاجتماع
          </h1>
          <p style={{ fontSize: '0.95rem', color: '#9ca3af', lineHeight: '1.5', margin: 0 }}>
            لقد تم قطع الاتصال بنجاح. يمكنك الآن إغلاق هذه الصفحة بأمان للعودة إلى التطبيق الرئيسي.
          </p>
        </div>

        <button
          className="lk-button"
          onClick={handleClose}
          style={{
            marginTop: '8px',
            width: '100%',
            padding: '12px 24px',
            backgroundColor: 'rgba(255, 255, 255, 0.08)',
            color: '#ffffff',
            border: '1px solid rgba(255, 255, 255, 0.15)',
            borderRadius: '8px',
            fontWeight: 'bold',
            cursor: 'pointer',
            transition: 'all 0.2s ease-in-out',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.12)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'rgba(255, 255, 255, 0.08)';
          }}
        >
          العودة للرئيسية
        </button>
      </div>

      <style jsx global>{`
        @keyframes fade-in {
          from {
            opacity: 0;
            transform: translateY(12px);
          }
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }
        @keyframes pulse-glow {
          0%,
          100% {
            box-shadow: 0 0 10px rgba(239, 68, 68, 0.2);
            border-color: #ef4444;
          }
          50% {
            box-shadow: 0 0 20px rgba(239, 68, 68, 0.45);
            border-color: #f87171;
          }
        }
      `}</style>
    </main>
  );
}
