import { useEffect } from "react";

const SITE = "Life at DAUST";

/** Sets the browser tab title, e.g. "Shop | Life at DAUST". Restores the default on unmount. */
export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} | ${SITE}` : `${SITE} | Official DAUST campus store`;
    return () => { document.title = `${SITE} | Official DAUST campus store`; };
  }, [title]);
}
