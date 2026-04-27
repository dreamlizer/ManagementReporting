"use client";

import { useRouter as useNextRouter } from "next/navigation";
import {
  Dispatch,
  ReactNode,
  SetStateAction,
  createContext,
  startTransition,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState
} from "react";

type NavigateOptions = {
  scroll?: boolean;
};

type NativeViewTransition = {
  ready: Promise<void>;
  finished: Promise<void>;
  updateCallbackDone: Promise<void>;
  skipTransition: () => void;
};

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void | Promise<void>) => NativeViewTransition;
};

type FinishViewTransition = (() => void) | null;

const VIEW_TRANSITION_CLASS = "viewTransitionActive";
const VIEW_TRANSITION_FALLBACK_MS = 2400;
const FALLBACK_LEAVE_MS = 270;
export const VIEW_TRANSITION_BRIDGE_DELAY = 70;
const FinishViewTransitionContext = createContext<Dispatch<SetStateAction<FinishViewTransition>> | null>(null);

function getStartViewTransition() {
  if (typeof document === "undefined") return null;
  const viewTransitionDocument = document as ViewTransitionDocument;
  return viewTransitionDocument.startViewTransition?.bind(document) ?? null;
}

function runFallbackTransition(navigate: () => void) {
  document.documentElement.classList.add("routeFallbackLeaving");
  window.setTimeout(() => {
    navigate();
    document.documentElement.classList.remove("routeFallbackLeaving");
    document.documentElement.classList.add("routeFallbackEntering");
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        document.documentElement.classList.remove("routeFallbackEntering");
      });
    });
  }, FALLBACK_LEAVE_MS);
}

function useSetFinishViewTransition() {
  const setFinishViewTransition = useContext(FinishViewTransitionContext);
  if (!setFinishViewTransition) {
    throw new Error("useTransitionRouter must be used inside ViewTransitions.");
  }
  return setFinishViewTransition;
}

export function ViewTransitions({ children }: { children: ReactNode }) {
  const [finishViewTransition, setFinishViewTransition] = useState<FinishViewTransition>(null);

  useEffect(() => {
    if (!finishViewTransition) return;
    finishViewTransition();
    setFinishViewTransition(null);
  }, [finishViewTransition]);

  return <FinishViewTransitionContext.Provider value={setFinishViewTransition}>{children}</FinishViewTransitionContext.Provider>;
}

export function useTransitionRouter() {
  const router = useNextRouter();
  const setFinishViewTransition = useSetFinishViewTransition();

  const runTransition = useCallback(
    (navigate: () => void) => {
      const startViewTransition = getStartViewTransition();

      if (!startViewTransition) {
        runFallbackTransition(navigate);
        return;
      }

      document.documentElement.classList.add(VIEW_TRANSITION_CLASS);
      const transition = startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            let resolved = false;
            const fallback = window.setTimeout(resolveTransition, VIEW_TRANSITION_FALLBACK_MS);

            function resolveTransition() {
              if (resolved) return;
              resolved = true;
              window.clearTimeout(fallback);
              resolve();
            }

            startTransition(() => {
              navigate();
              setFinishViewTransition(() => resolveTransition);
            });
          })
      );

      transition.finished.finally(() => {
        document.documentElement.classList.remove(VIEW_TRANSITION_CLASS);
      });
    },
    [setFinishViewTransition]
  );

  return useMemo(
    () => ({
      ...router,
      push: (href: string, options?: NavigateOptions) => runTransition(() => router.push(href, options)),
      replace: (href: string, options?: NavigateOptions) => runTransition(() => router.replace(href, options)),
      back: () => runTransition(() => router.back()),
      forward: () => runTransition(() => router.forward())
    }),
    [router, runTransition]
  );
}
