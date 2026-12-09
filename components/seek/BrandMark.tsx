'use client';

import { useId } from 'react';

/**
 * Seek's logo ("Ribbon"): two ribbons, one warm and one white, joined into an S on an aubergine tile: the agency
 * and its client in one conversation. Every place that shows the Seek brand mark renders it through here, so the
 * logo only lives in this file (and in public/logo.svg, the same drawing as a file for icons).
 * Styles: app/seek-landing.css (classes: brand-).
 */

/** The square mark on its own. */
export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tile = 'bt' + id;
  const shine = 'bs' + id;
  const warm = 'bw' + id;
  return (
    <svg
      className={'brand-mark' + (className ? ' ' + className : '')}
      width={size}
      height={size}
      viewBox="0 0 512 512"
      aria-hidden="true"
      focusable="false"
      style={{ display: 'block', flex: 'none' }}
    >
      <defs>
        <linearGradient id={tile} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#8a2f92" />
          <stop offset="1" stopColor="#3a0c3c" />
        </linearGradient>
        <linearGradient id={shine} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".2" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={warm} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ff8a5c" />
          <stop offset="1" stopColor="#e2428f" />
        </linearGradient>
      </defs>
      <path d="M256 0C460 0 512 52 512 256S460 512 256 512 0 460 0 256 52 0 256 0Z" fill={`url(#${tile})`} />
      <path d="M256 0C460 0 512 52 512 256S460 512 256 512 0 460 0 256 52 0 256 0Z" fill={`url(#${shine})`} />
      <path d="M344 176A88 88 0 1 0 256 264" fill="none" stroke={`url(#${warm})`} strokeWidth="86" strokeLinecap="round" />
      <path d="M256 248A88 88 0 1 1 168 336" fill="none" stroke="#fff" strokeWidth="86" strokeLinecap="round" />
    </svg>
  );
}

/** The mark with the "Seek" wordmark, and optionally a small "by Convertt". */
export function BrandLogo({ size = 24, by = false }: { size?: number; by?: boolean }) {
  return (
    <span className="brand-logo" style={{ gap: Math.round(size * 0.34) }}>
      <BrandMark size={size} />
      <b style={{ fontSize: Math.round(size * 0.7) }}>Seek</b>
      {by && <small>by Convertt</small>}
    </span>
  );
}
