import React, { useState } from "react";

interface FadeImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  fallbackSrc?: string;
}

/**
 * Smoothly fades images in once loaded instead of popping abruptly.
 */
export default function FadeImage({ className = "", onLoad, onError, fallbackSrc, src, ...rest }: FadeImageProps) {
  const [loaded, setLoaded] = useState(false);
  const [errored, setErrored] = useState(false);

  const effectiveSrc = errored && fallbackSrc ? fallbackSrc : src;

  return (
    <img
      {...rest}
      src={effectiveSrc}
      onLoad={(e) => {
        setLoaded(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        if (!errored && fallbackSrc) {
          setErrored(true);
        } else {
          setLoaded(true);
        }
        onError?.(e);
      }}
      className={`${className} transition-opacity duration-300 ${loaded ? "opacity-100" : "opacity-0"}`}
    />
  );
}
