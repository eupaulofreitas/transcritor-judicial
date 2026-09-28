'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  RotateCw,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
  AlertCircle,
  Clock,
  KeyRound,
} from 'lucide-react';
import { AudioMetadata } from '@/domain/entities/transcription-job';

interface MediaPlayerProps {
  jobId: string;
  audioMetadata: AudioMetadata;
  token: string | null;
  seekTime?: number | null;
  seekNonce?: number;
  /** When set, auto-stop playback at this time (used by timestamp click) */
  endTime?: number | null;
  onTimeUpdate?: (currentTime: number) => void;
  needsReauth?: boolean;
  onReauthRequested?: () => void;
}

import { formatTimeDisplay, formatTimestampFull } from '@/domain/formatting/time-format';

export { formatTimeDisplay, formatTimestampFull };

export function MediaPlayer({
  jobId,
  audioMetadata,
  token,
  seekTime,
  seekNonce,
  endTime,
  onTimeUpdate,
  needsReauth,
  onReauthRequested,
}: MediaPlayerProps) {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  // Track the auto-stop endTime without causing re-renders on every frame
  const endTimeRef = useRef<number | null>(null);

  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState<number>(
    audioMetadata.durationSeconds > 0 ? audioMetadata.durationSeconds : 0
  );
  const [volume, setVolume] = useState(1);
  const [isMuted, setIsMuted] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isVideoVisible, setIsVideoVisible] = useState(false);
  const [hasError, setHasError] = useState(false);
  const [isSessionError, setIsSessionError] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  // Whether the media element has loaded metadata (src is valid and accessible)
  const [mediaReady, setMediaReady] = useState(false);

  const isVideo = audioMetadata.mimeType?.toLowerCase().includes('video');

  // Media source URL — authenticated via secure __session cookie (NO token in query string)
  // Only set src after we have a valid session (token !== null means user is authenticated)
  const mediaSrc = (jobId && token) ? `/api/transcriptions/${jobId}/media` : '';

  // ── Seek: handle external seek requests (timestamp click)
  useEffect(() => {
    if (seekTime !== undefined && seekTime !== null && mediaRef.current) {
      mediaRef.current.currentTime = seekTime;
      mediaRef.current.play().catch((err) => {
        if (err?.name !== 'AbortError') {
          console.warn('Seek play caught:', err);
        }
      });
    }
  }, [seekTime, seekNonce]);

  // ── Auto-stop: track endTime in ref so it's available in timeupdate without stale closure
  useEffect(() => {
    endTimeRef.current = (endTime !== undefined && endTime !== null) ? endTime : null;
  }, [endTime]);

  // ── Reload when jobId changes or token becomes available (re-authentication)
  useEffect(() => {
    if (mediaRef.current && mediaSrc) {
      setMediaReady(false);
      setHasError(false);
      setIsSessionError(false);
      setErrorMessage(null);
      mediaRef.current.load();
    }
  }, [jobId, mediaSrc]);

  const togglePlay = useCallback(() => {
    if (!mediaRef.current) return;
    if (isPlaying) {
      mediaRef.current.pause();
      setIsPlaying(false);
    } else {
      mediaRef.current
        .play()
        .then(() => {
          setIsPlaying(true);
          setHasError(false);
          setIsSessionError(false);
          setErrorMessage(null);
        })
        .catch(async (err) => {
          setIsPlaying(false);
          // Ignore AbortError: play() was intentionally interrupted by pause()
          if (err && (err.name === 'AbortError' || err.code === 20)) {
            return;
          }
          console.error('Falha ao reproduzir mídia:', err);
          // Probe session to differentiate auth failure from network error
          try {
            const check = await fetch('/api/auth/session', { method: 'GET' });
            if (check.ok) {
              const data = await check.json();
              if (!data.authenticated) {
                setHasError(true);
                setIsSessionError(true);
                setErrorMessage('Para acessar a mídia privada, confirme novamente sua autenticação.');
                return;
              }
            }
          } catch {
            // ignore network probe failure
          }
          setHasError(true);
          setIsSessionError(false);
          setErrorMessage('Não foi possível iniciar a reprodução. Verifique a conexão.');
        });
    }
  }, [isPlaying]);

  const handleTimeUpdate = () => {
    if (!mediaRef.current) return;
    const cur = mediaRef.current.currentTime;
    setCurrentTime(cur);
    onTimeUpdate?.(cur);

    // Auto-stop at endTime (segment playback)
    if (endTimeRef.current !== null && cur >= endTimeRef.current) {
      mediaRef.current.pause();
      setIsPlaying(false);
      endTimeRef.current = null; // clear so normal playback resumes after
    }
  };

  const handleLoadedMetadata = () => {
    if (!mediaRef.current) return;
    const mediaDuration = mediaRef.current.duration;
    if (mediaDuration && !isNaN(mediaDuration) && mediaDuration > 0 && isFinite(mediaDuration)) {
      setDuration(mediaDuration);
    }
    setMediaReady(true);
    setHasError(false);
    setIsSessionError(false);
    setErrorMessage(null);
  };

  const handleDurationChange = () => {
    if (!mediaRef.current) return;
    const d = mediaRef.current.duration;
    if (d && !isNaN(d) && d > 0 && isFinite(d)) {
      setDuration(d);
    }
  };

  const handleError = async () => {
    // Only show error if we actually had a src set (token != null)
    if (!mediaSrc) return;
    setIsPlaying(false);
    setMediaReady(false);
    try {
      const check = await fetch('/api/auth/session', { method: 'GET' });
      if (check.ok) {
        const data = await check.json();
        if (!data.authenticated) {
          setHasError(true);
          setIsSessionError(true);
          setErrorMessage('Para acessar a mídia privada, confirme novamente sua autenticação.');
          return;
        }
      }
    } catch {
      // ignore
    }
    setHasError(true);
    setIsSessionError(false);
    setErrorMessage('Erro ao carregar fluxo de mídia privado.');
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressBarRef.current || !mediaRef.current || duration <= 0) return;
    // Clear any auto-stop target when user manually seeks
    endTimeRef.current = null;
    const rect = progressBarRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const fraction = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = fraction * duration;
    mediaRef.current.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const skipSeconds = (offset: number) => {
    if (!mediaRef.current) return;
    // Clear auto-stop when user skips manually
    endTimeRef.current = null;
    const newTime = Math.max(0, Math.min(duration, mediaRef.current.currentTime + offset));
    mediaRef.current.currentTime = newTime;
    setCurrentTime(newTime);
  };

  const toggleMute = () => {
    if (!mediaRef.current) return;
    const nextMuted = !isMuted;
    mediaRef.current.muted = nextMuted;
    setIsMuted(nextMuted);
  };

  const handleVolumeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setVolume(val);
    if (mediaRef.current) {
      mediaRef.current.volume = val;
      mediaRef.current.muted = val === 0;
      setIsMuted(val === 0);
    }
  };

  const handleRateChange = () => {
    const rates = [1, 1.25, 1.5, 2];
    const currentIndex = rates.indexOf(playbackRate);
    const nextRate = rates[(currentIndex + 1) % rates.length];
    setPlaybackRate(nextRate);
    if (mediaRef.current) {
      mediaRef.current.playbackRate = nextRate;
    }
  };

  const progressPercent = duration > 0 ? (currentTime / duration) * 100 : 0;
  const isAuthIssue = isSessionError || needsReauth;

  // Shared event handlers for both <video> and <audio>
  const mediaEventHandlers = {
    onTimeUpdate: handleTimeUpdate,
    onLoadedMetadata: handleLoadedMetadata,
    onDurationChange: handleDurationChange,
    onError: handleError,
    onEnded: () => {
      setIsPlaying(false);
      endTimeRef.current = null;
    },
    onPlay: () => setIsPlaying(true),
    onPause: () => setIsPlaying(false),
  };

  return (
    <div
      style={{
        background: 'var(--color-surface)',
        border: '1px solid var(--color-border)',
        borderRadius: '12px',
        padding: '16px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: '12px',
        boxShadow: 'var(--shadow-card)',
      }}
    >
      {/* 
        Video element — ALWAYS rendered in DOM when media is video.
        Uses CSS visibility + height trick to avoid element unmounting,
        which would destroy the media buffer and trigger error events.
        display:none would cause the browser to abort loading, firing the error event.
      */}
      {isVideo && (
        <div
          style={{
            position: 'relative',
            width: '100%',
            borderRadius: '8px',
            overflow: 'hidden',
            background: isVideoVisible ? '#000000' : 'transparent',
            // CSS-only toggle: keeps DOM element alive, preserves buffer
            height: isVideoVisible ? 'auto' : '0px',
            maxHeight: isVideoVisible ? '340px' : '0px',
            visibility: isVideoVisible ? 'visible' : 'hidden',
            marginBottom: isVideoVisible ? '4px' : '0px',
            transition: 'max-height 0.2s ease',
          }}
        >
          <video
            ref={(el) => {
              if (el) mediaRef.current = el;
            }}
            src={mediaSrc}
            {...mediaEventHandlers}
            playsInline
            controls={false}
            preload="metadata"
            style={{ width: '100%', maxHeight: '340px', objectFit: 'contain', display: 'block' }}
          />
        </div>
      )}

      {/* Audio element — hidden natively, always present */}
      {!isVideo && (
        <audio
          ref={(el) => {
            if (el) mediaRef.current = el;
          }}
          src={mediaSrc}
          {...mediaEventHandlers}
          preload="metadata"
        />
      )}

      {/* No media source warning (not authenticated yet) */}
      {!mediaSrc && !hasError && (
        <div
          style={{
            padding: '8px 14px',
            background: 'var(--color-primary-light)',
            border: '1px solid rgba(27, 81, 77, 0.2)',
            borderRadius: '8px',
            color: 'var(--color-primary)',
            fontSize: '0.82rem',
          }}
        >
          Carregando mídia segura...
        </div>
      )}

      {/* Differentiated Error / Re-authentication Banner */}
      {(hasError || isAuthIssue) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '10px',
            padding: '10px 14px',
            borderRadius: '8px',
            background: isAuthIssue ? 'var(--color-warning-bg)' : 'var(--color-danger-bg)',
            border: isAuthIssue ? '1px solid var(--color-warning-border)' : '1px solid var(--color-danger-border)',
            color: isAuthIssue ? 'var(--color-warning)' : 'var(--color-danger)',
            fontSize: '0.82rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            {isAuthIssue ? <KeyRound size={16} /> : <AlertCircle size={16} />}
            <span>
              {isAuthIssue
                ? 'Para acessar a mídia privada, confirme novamente sua autenticação.'
                : errorMessage || 'Erro ao carregar fluxo de mídia privado.'}
            </span>
          </div>

          {isAuthIssue && onReauthRequested && (
            <button
              onClick={onReauthRequested}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: 'var(--color-primary)',
                color: '#ffffff',
                border: 'none',
                borderRadius: '6px',
                padding: '6px 12px',
                fontSize: '0.78rem',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
                boxShadow: '0 2px 6px rgba(27, 81, 77, 0.25)',
              }}
            >
              <KeyRound size={13} />
              Confirmar Autenticação
            </button>
          )}
        </div>
      )}

      {/* Scrubber & Time */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div
          ref={progressBarRef}
          onClick={handleSeek}
          style={{
            height: '8px',
            background: 'var(--color-border-subtle)',
            borderRadius: '999px',
            position: 'relative',
            cursor: duration > 0 ? 'pointer' : 'default',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              left: 0,
              top: 0,
              bottom: 0,
              width: `${Math.min(100, Math.max(0, progressPercent))}%`,
              background: 'linear-gradient(90deg, var(--color-primary), var(--color-accent))',
              borderRadius: '999px',
              transition: 'width 0.1s linear',
            }}
          />
        </div>

        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            fontSize: '0.78rem',
            color: 'var(--color-text-muted)',
            fontFamily: 'monospace',
          }}
        >
          <span>{formatTimeDisplay(currentTime)}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Clock size={12} color="var(--color-text-subtle)" />
            <span>{formatTimeDisplay(duration)}</span>
          </div>
        </div>
      </div>

      {/* Controls Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: '12px',
        }}
      >
        {/* Playback action buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <button
            onClick={() => skipSeconds(-10)}
            title="Voltar 10 segundos"
            style={{
              background: 'var(--color-surface-elevated)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-text)',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={15} />
          </button>

          <button
            id="media-play-pause-btn"
            onClick={togglePlay}
            disabled={!token}
            title={isPlaying ? 'Pausar' : 'Reproduzir'}
            style={{
              background: 'var(--color-primary)',
              border: 'none',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              cursor: token ? 'pointer' : 'not-allowed',
              boxShadow: '0 2px 8px rgba(27, 81, 77, 0.35)',
              transition: 'transform 0.15s ease',
            }}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: '2px' }} />}
          </button>

          <button
            onClick={() => skipSeconds(10)}
            title="Avançar 10 segundos"
            style={{
              background: 'var(--color-surface-elevated)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--color-text)',
              cursor: 'pointer',
            }}
          >
            <RotateCw size={15} />
          </button>

          <button
            onClick={handleRateChange}
            title="Velocidade de reprodução"
            style={{
              background: 'var(--color-surface-elevated)',
              border: '1px solid var(--color-border)',
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '0.75rem',
              fontWeight: 600,
              color: 'var(--color-primary)',
              cursor: 'pointer',
            }}
          >
            {playbackRate}x
          </button>
        </div>

        {/* Volume & Video Preview Toggle */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          {isVideo && (
            <button
              id="media-toggle-video-btn"
              onClick={() => setIsVideoVisible((prev) => !prev)}
              title={isVideoVisible ? 'Ocultar vídeo' : 'Exibir vídeo'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: isVideoVisible ? 'var(--color-primary-light)' : 'var(--color-surface-elevated)',
                border: isVideoVisible ? '1px solid rgba(27, 81, 77, 0.3)' : '1px solid var(--color-border)',
                borderRadius: '6px',
                padding: '5px 12px',
                fontSize: '0.76rem',
                fontWeight: 600,
                color: isVideoVisible ? 'var(--color-primary)' : 'var(--color-text)',
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              {isVideoVisible ? <VideoOff size={14} /> : <Video size={14} />}
              <span>{isVideoVisible ? 'Ocultar Vídeo' : 'Ver Vídeo'}</span>
            </button>
          )}

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <button
              onClick={toggleMute}
              title={isMuted ? 'Desmutar' : 'Mutar'}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--color-text-muted)',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
              }}
            >
              {isMuted || volume === 0 ? <VolumeX size={17} /> : <Volume2 size={17} />}
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.05"
              value={isMuted ? 0 : volume}
              onChange={handleVolumeChange}
              style={{
                width: '70px',
                height: '4px',
                accentColor: 'var(--color-primary)',
                cursor: 'pointer',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
