// The web build (Vercel) is untouched. The desktop build sets SEEK_DESKTOP=1 to export the
// same pages as static files into desktop/web, which the Electron app serves locally.
const desktop = process.env.SEEK_DESKTOP === '1';

// Convertt Space integration: Space's server calls /api/integrations/space/* on Seek's own address, which forwards to
// the seek-space edge function. Only Seek itself and Space may show Seek in a frame (Space's Messages panel).
const SUPABASE = (process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://dvpjbczqmfuuxluvxopq.supabase.co').replace(/\/+$/, '');
const FRAMERS = ["'self'", 'https://convertt-space.vercel.app', ...(process.env.SEEK_FRAME_ORIGINS || '').split(/[\s,]+/).filter(Boolean)];

/** @type {import('next').NextConfig} */
const nextConfig = desktop
  ? {
      output: 'export',
      distDir: 'desktop/web',
      trailingSlash: true,
      images: { unoptimized: true },
      // Google won't accept the desktop app's 127.0.0.1 origin, so the desktop build signs in by email
      env: { NEXT_PUBLIC_SEEK_DESKTOP: '1' },
    }
  : {
      async rewrites() {
        return [{ source: '/api/integrations/space/:path*', destination: `${SUPABASE}/functions/v1/seek-space/:path*` }];
      },
      async headers() {
        return [{ source: '/:path*', headers: [{ key: 'Content-Security-Policy', value: `frame-ancestors ${FRAMERS.join(' ')}` }] }];
      },
    };

export default nextConfig;
