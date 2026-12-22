// A photo in the logo's own shape: a rounded, upright hexagon with a bold outline.
const SHAPE = "M88.5 6.6Q100 0 111.5 6.6L188.5 51Q200 57.7 200 71V160Q200 173.200 188.500 179.900L111.500 224.300Q100 231 88.500 224.300L11.500 179.900Q0 173.200 0 160V71Q0 57.700 11.500 51Z";

export function Hex({ photo, alt, className = "" }: { photo: string; alt: string; className?: string }) {
  return (
    <svg viewBox="-6 -6 212 243" role="img" aria-label={alt} className={`hex ${className}`}>
      <clipPath id={`hex-${photo}`}><path d={SHAPE} /></clipPath>
      <image href={`/photos/${photo}.webp`} width="204" height="231" x="-2" preserveAspectRatio="xMidYMid slice" clipPath={`url(#hex-${photo})`} />
      <path d={SHAPE} className="line" />
    </svg>
  );
}
