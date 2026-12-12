const artwork = {
  library: new URL('../../../../packages/ui/assets/cutit/cutit-suy-nghi.webp', import.meta.url).href,
  lessons: new URL('../../../../packages/ui/assets/cutit/cutit-nhac-hoc.webp', import.meta.url).href,
  preview: new URL('../../../../packages/ui/assets/cutit/cutit-chao.webp', import.meta.url).href,
  release: new URL('../../../../packages/ui/assets/cutit/cutit-an-mung.webp', import.meta.url).href,
};

export function ContentArtwork({ scene }: { scene: keyof typeof artwork }) {
  return <img className="content-artwork" src={artwork[scene]} alt="" width={128} height={128} />;
}

export function ContentEmpty({ scene, title, hint }: { scene: keyof typeof artwork; title: string; hint?: string }) {
  return <div className="content-empty">
    <ContentArtwork scene={scene} />
    <p><strong>{title}</strong></p>
    {hint && <p className="muted">{hint}</p>}
  </div>;
}
