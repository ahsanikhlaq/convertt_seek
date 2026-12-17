'use client';

/**
 * Seek's logo: a white S made of two rounded halves meeting (the agency and its client in one conversation), with an
 * amber and a magenta dot, on a plum tile. Every place that shows the Seek brand mark renders it through here; the
 * picture is public/brand-mark.png (and the app icons public/icon*.png, public/logo.svg, desktop/assets/icon.png,
 * all made from brand/new/seek-icon-1024.png).
 * Styles: app/seek-landing.css (classes: brand-).
 */

/** The square mark on its own. */
export function BrandMark({ size = 24, className }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={'brand-mark' + (className ? ' ' + className : '')}
      src="/brand-mark.png"
      width={size}
      height={size}
      alt=""
      aria-hidden="true"
      draggable={false}
      style={{ display: 'block', flex: 'none', width: size, height: size, borderRadius: Math.round(size * 0.2) }}
    />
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
