import { useEffect, useState } from "react";
import type { ImageAsset } from "./assets";
import { prepareImage, type ImageRendition } from "./rendition";

export function ImagePixels({
  id,
  asset,
  pixels,
  label,
}: {
  id: string;
  asset?: ImageAsset;
  pixels?: ImageRendition;
  label: string;
}) {
  const [loaded, setLoaded] = useState<{
    asset: ImageAsset;
    image?: ImageRendition;
    error?: string;
  }>();
  useEffect(() => {
    if (!asset || pixels) return;
    let active = true;
    void prepareImage(id, asset).then(
      (image) => {
        if (active) setLoaded({ asset, image });
      },
      (error: unknown) => {
        if (active)
          setLoaded({
            asset,
            error: error instanceof Error ? error.message : String(error),
          });
      },
    );
    return () => {
      active = false;
    };
  }, [id, asset, pixels]);
  const current = loaded?.asset === asset ? loaded : undefined;
  const image = pixels ?? current?.image;
  if (image)
    return (
      <image
        width={1}
        height={1}
        href={image.href}
        preserveAspectRatio="none"
        pointerEvents="all"
        aria-label={label}
      />
    );
  return (
    <g
      aria-label={
        current?.error ??
        (asset ? "Preparing image" : "Original image is missing")
      }
    >
      <title>
        {current?.error ??
          (asset ? "Preparing image" : "Original image is missing")}
      </title>
      <rect
        width={1}
        height={1}
        fill="#f4f8fa"
        stroke="#617985"
        vectorEffect="non-scaling-stroke"
        strokeWidth={1}
      />
    </g>
  );
}
