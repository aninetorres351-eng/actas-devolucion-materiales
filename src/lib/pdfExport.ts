export interface ImageLoadStats {
  total: number;
  loaded: number;
  failed: number;
}

/**
 * Espera `frames` ciclos de requestAnimationFrame para asegurar que React
 * haya montado y pintado las etiquetas `<img>` en el DOM antes de `window.print()`.
 */
export function waitForNextPaint(frames = 2): Promise<void> {
  return new Promise((resolve) => {
    let remaining = Math.max(1, frames);
    const step = () => {
      remaining -= 1;
      if (remaining <= 0) {
        resolve();
      } else {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  });
}

/**
 * Espera a que todas las etiquetas `<img>` dentro de `container` hayan terminado
 * de cargarse y decodificarse (o reportado error / timeout) antes de `window.print()`.
 */
export async function waitForImagesInContainer(
  container: HTMLElement,
  timeoutMs = 10000
): Promise<ImageLoadStats> {
  const imgs = Array.from(container.querySelectorAll('img')).filter((img) => {
    const attrSrc = img.getAttribute('src');
    return Boolean(attrSrc && attrSrc.trim().length > 0);
  });

  if (imgs.length === 0) {
    return { total: 0, loaded: 0, failed: 0 };
  }

  let loaded = 0;
  let failed = 0;

  await Promise.all(
    imgs.map((img) => {
      const tryDecode = async () => {
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // Algunos navegadores lanzan decode() en SVG/data URLs aunque naturalWidth > 0
          }
        }
      };

      if (img.complete) {
        if (img.naturalWidth > 0) {
          return tryDecode().then(() => {
            loaded += 1;
          });
        }
        failed += 1;
        return Promise.resolve();
      }

      return new Promise<void>((resolve) => {
        let settled = false;
        const timer = window.setTimeout(() => {
          if (settled) return;
          settled = true;
          cleanup();
          if (img.complete && img.naturalWidth > 0) {
            loaded += 1;
          } else {
            failed += 1;
          }
          resolve();
        }, timeoutMs);

        const onLoad = () => {
          if (settled) return;
          settled = true;
          cleanup();
          void tryDecode().finally(() => {
            if (img.naturalWidth > 0) {
              loaded += 1;
            } else {
              failed += 1;
            }
            resolve();
          });
        };

        const onError = () => {
          if (settled) return;
          settled = true;
          cleanup();
          failed += 1;
          resolve();
        };

        const cleanup = () => {
          window.clearTimeout(timer);
          img.removeEventListener('load', onLoad);
          img.removeEventListener('error', onError);
        };

        img.addEventListener('load', onLoad, { once: true });
        img.addEventListener('error', onError, { once: true });
      });
    })
  );

  return { total: imgs.length, loaded, failed };
}
