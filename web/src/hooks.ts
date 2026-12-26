import { useEffect, useState } from "react";
import { ApiError } from "./api";

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  loading: boolean;
  reload: () => void;
  set: (value: T) => void;
}

export function useLoad<T>(load: () => Promise<T>, deps: unknown[]): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [turn, setTurn] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true);
    setError(null);
    load()
      .then((value) => live && setData(value))
      .catch((e) => live && setError(e instanceof ApiError ? e.message : "Something went wrong. Try again in a moment."))
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [...deps, turn]);
  return { data, error, loading, reload: () => setTurn((t) => t + 1), set: setData };
}

export function useTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} | Tenderfoot` : "Tenderfoot";
  }, [title]);
}
