import { useState } from 'react';

// Starred sites, kept in localStorage so they survive a reload. The name is stored too, so the
// Favorites menu can list them before the polygon file has loaded.
export interface Favorite {
  id: string; // EPA ID
  name: string;
}

const KEY = 'spillover:favorites:v1';

function read(): Favorite[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.flatMap((f: Record<string, unknown>): Favorite[] =>
      typeof f?.id === 'string' && typeof f?.name === 'string' ? [{ id: f.id, name: f.name }] : [],
    );
  } catch {
    return []; // storage blocked or entry corrupt: start empty
  }
}

function write(list: Favorite[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* saving is best effort */
  }
}

export function useFavorites() {
  const [favorites, setFavorites] = useState<Favorite[]>(read);

  const isFavorite = (id: string) => favorites.some((f) => f.id === id);

  const toggleFavorite = (id: string, name: string) => {
    const next = isFavorite(id)
      ? favorites.filter((f) => f.id !== id)
      : [...favorites, { id, name }];
    write(next);
    setFavorites(next);
  };

  return { favorites, isFavorite, toggleFavorite };
}
