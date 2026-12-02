import { useEffect, useRef, useState } from "react";

/** True once the element has come within `margin` of the viewport (sticky). */
export function useInView<T extends Element>(margin = "600px") {
  const ref = useRef<T>(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    if (inView || !ref.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: margin }
    );
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [inView, margin]);
  return [ref, inView] as const;
}
