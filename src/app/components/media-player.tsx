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
} from 'lucide-react';
import { AudioMetadata } from '@/domain/entities/transcription-job';

interface MediaPlayerProps {
  jobId: string;
  audioMetadata: AudioMetadata;
  token: string | null;
  seekTime?: number | null;
  onTimeUpdate?: (currentTime: number) => void;
}

export function formatTimeDisplay(sec: number): string {
  if (isNaN(sec) || sec < 0) return '00:00';
  const totalSecs = Math.floor(sec);
  const hours = Math.floor(totalSecs / 3600);
  const minutes = Math.floor((totalSecs % 3600) / 60);
  const seconds = totalSecs % 60;
  if (hours > 0) {
    return `${hours.toString().padStart(2, '0')}:${minutes
      .toString()
      .padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  }
  return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
}

export function MediaPlayer({
  jobId,
  audioMetadata,
  token,
  seekTime,
  onTimeUpdate,
}: MediaPlayerProps) {
  const mediaRef = useRef<HTMLMediaElement | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);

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
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const isVideo = audioMetadata.mimeType?.toLowerCase().includes('video');

  // Media source URL with authentication token query param
  const mediaSrc = token
    ? `/api/transcriptions/${jobId}/media?token=${encodeURIComponent(token)}`
    : '';

  // Handle external seek requests (e.g. clicking a transcript timestamp)
  useEffect(() => {
    if (seekTime !== undefined && seekTime !== null && mediaRef.current) {
      mediaRef.current.currentTime = seekTime;
      mediaRef.current.play().catch(() => {});
    }
  }, [seekTime]);

  const togglePlay = useCallback(() => {
    if (!mediaRef.current) return;
    if (isPlaying) {
      mediaRef.current.pause();
      setIsPlaying(false);
    } else {
      mediaRef.current
        .play()
        .then(() => setIsPlaying(true))
        .catch((err) => {
          console.error('Falha ao reproduzir mídia:', err);
          setHasError(true);
          setErrorMessage('Não foi possível iniciar a reprodução. Verifique a conexão.');
        });
    }
  }, [isPlaying]);

  const handleTimeUpdate = () => {
    if (!mediaRef.current) return;
    const cur = mediaRef.current.currentTime;
    setCurrentTime(cur);
    onTimeUpdate?.(cur);
  };

  const handleLoadedMetadata = () => {
    if (!mediaRef.current) return;
    const mediaDuration = mediaRef.current.duration;
    if (mediaDuration && !isNaN(mediaDuration) && mediaDuration > 0) {
      setDuration(mediaDuration);
    }
    setHasError(false);
    setErrorMessage(null);
  };

  const handleError = () => {
    setHasError(true);
    setErrorMessage('Erro ao carregar fluxo de mídia privado.');
    setIsPlaying(false);
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!progressBarRef.current || !mediaRef.current || duration <= 0) return;
    const rect = progressBarRef.current.getBoundingClientRect();
    const clickX = e.clientX - rect.left;
    const fraction = Math.max(0, Math.min(1, clickX / rect.width));
    const targetTime = fraction * duration;
    mediaRef.current.currentTime = targetTime;
    setCurrentTime(targetTime);
  };

  const skipSeconds = (offset: number) => {
    if (!mediaRef.current) return;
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

  return (
    <div
      style={{
        background: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(12px)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        borderRadius: '12px',
        padding: '14px 18px',
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        boxShadow: '0 4px 20px -2px rgba(0, 0, 0, 0.4)',
      }}
    >
      {/* Optional Video Display */}
      {isVideo && isVideoVisible && (
        <div
          style={{
            position: 'relative',
            width: '100%',
            maxHeight: '340px',
            background: '#000000',
            borderRadius: '8px',
            overflow: 'hidden',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            marginBottom: '4px',
          }}
        >
          <video
            ref={(el) => {
              if (el) mediaRef.current = el;
            }}
            src={mediaSrc}
            onTimeUpdate={handleTimeUpdate}
            onLoadedMetadata={handleLoadedMetadata}
            onError={handleError}
            onEnded={() => setIsPlaying(false)}
            playsInline
            style={{ width: '100%', maxHeight: '340px', objectFit: 'contain' }}
          />
        </div>
      )}

      {/* Hidden audio element if not using video preview or if audio-only */}
      {(!isVideo || !isVideoVisible) && (
        <audio
          ref={(el) => {
            if (el) mediaRef.current = el;
          }}
          src={mediaSrc}
          onTimeUpdate={handleTimeUpdate}
          onLoadedMetadata={handleLoadedMetadata}
          onError={handleError}
          onEnded={() => setIsPlaying(false)}
        />
      )}

      {/* Error message */}
      {hasError && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            padding: '8px 12px',
            borderRadius: '6px',
            background: 'rgba(239, 68, 68, 0.12)',
            border: '1px solid rgba(239, 68, 68, 0.25)',
            color: '#f87171',
            fontSize: '0.8rem',
          }}
        >
          <AlertCircle size={15} />
          <span>{errorMessage || 'Erro ao reproduzir arquivo.'}</span>
        </div>
      )}

      {/* Scrubber & Time */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
        <div
          ref={progressBarRef}
          onClick={handleSeek}
          style={{
            height: '8px',
            background: 'rgba(255, 255, 255, 0.1)',
            borderRadius: '999px',
            position: 'relative',
            cursor: 'pointer',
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
              background: 'linear-gradient(90deg, #6366f1, #38bdf8)',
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
            color: '#94a3b8',
            fontFamily: 'monospace',
          }}
        >
          <span>{formatTimeDisplay(currentTime)}</span>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <Clock size={12} color="#64748b" />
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
              background: 'rgba(255, 255, 255, 0.06)',
              border: 'none',
              borderRadius: '6px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#cbd5e1',
              cursor: 'pointer',
            }}
          >
            <RotateCcw size={15} />
          </button>

          <button
            onClick={togglePlay}
            disabled={!token}
            title={isPlaying ? 'Pausar' : 'Reproduzir'}
            style={{
              background: 'linear-gradient(135deg, #6366f1, #4f46e5)',
              border: 'none',
              borderRadius: '50%',
              width: '40px',
              height: '40px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#ffffff',
              cursor: token ? 'pointer' : 'not-allowed',
              boxShadow: '0 2px 10px rgba(99, 102, 241, 0.4)',
              transition: 'transform 0.15s ease',
            }}
          >
            {isPlaying ? <Pause size={18} /> : <Play size={18} style={{ marginLeft: '2px' }} />}
          </button>

          <button
            onClick={() => skipSeconds(10)}
            title="Avançar 10 segundos"
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: 'none',
              borderRadius: '6px',
              width: '32px',
              height: '32px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#cbd5e1',
              cursor: 'pointer',
            }}
          >
            <RotateCw size={15} />
          </button>

          <button
            onClick={handleRateChange}
            title="Velocidade de reprodução"
            style={{
              background: 'rgba(255, 255, 255, 0.06)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
              borderRadius: '6px',
              padding: '4px 8px',
              fontSize: '0.75rem',
              fontWeight: 600,
              color: '#a5b4fc',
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
              onClick={() => setIsVideoVisible((prev) => !prev)}
              title={isVideoVisible ? 'Ocultar vídeo' : 'Exibir vídeo'}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                background: isVideoVisible ? 'rgba(99, 102, 241, 0.2)' : 'rgba(255, 255, 255, 0.06)',
                border: '1px solid rgba(255, 255, 255, 0.1)',
                borderRadius: '6px',
                padding: '4px 10px',
                fontSize: '0.74rem',
                color: isVideoVisible ? '#a5b4fc' : '#cbd5e1',
                cursor: 'pointer',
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
                color: '#94a3b8',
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
                accentColor: '#6366f1',
                cursor: 'pointer',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
