import { useEffect, useState } from "react";

export type Route =
  | { name: "home" }
  | { name: "rules" }
  | { name: "join"; pin: string }
  | { name: "room"; pin: string }
  | { name: "notFound" };

export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, "") || "/";
  if (path === "/") return { name: "home" };
  if (path === "/rules") return { name: "rules" };

  const join = path.match(/^\/join\/(\d{6})$/);
  if (join) return { name: "join", pin: join[1] };

  const room = path.match(/^\/room\/(\d{6})$/);
  if (room) return { name: "room", pin: room[1] };

  return { name: "notFound" };
}

export function navigate(path: string, replace = false): void {
  if (path === window.location.pathname) return;
  if (replace) window.history.replaceState(null, "", path);
  else window.history.pushState(null, "", path);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo(0, 0);
}

export function useRoute(): Route {
  const [route, setRoute] = useState(() => parseRoute(window.location.pathname));

  useEffect(() => {
    const update = () => setRoute(parseRoute(window.location.pathname));
    window.addEventListener("popstate", update);
    return () => window.removeEventListener("popstate", update);
  }, []);

  return route;
}
