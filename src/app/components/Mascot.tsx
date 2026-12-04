const artwork = {
  welcome: { width: 324, height: 384 },
  rest: { width: 384, height: 368 },
  listen: { width: 317, height: 384 },
  firefly: { width: 384, height: 328 },
} as const;

export default function Mascot({ pose, className = "", alt = "" }: {
  pose: keyof typeof artwork;
  className?: string;
  alt?: string;
}) {
  const { width, height } = artwork[pose];
  // The same local WebP files are served by Next and bundled into the offline Android shell.
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={`/mascots/${pose}.webp`} className={`field-mascot ${className}`} width={width} height={height} alt={alt} decoding="async" />;
}
