import { useState } from 'react';
import { NewsFeed } from './NewsFeed';
import { TitleBar } from './TitleBar';
import { SiteSummary } from './SiteSummary';
import { SitesStatistics } from './StatisticsInformation';
import type { SiteData } from './Polygons';
import type { TimeKey } from './filters';
import styles from './spillover.module.css';
import { PanelProvider } from './SlidePanel';
import type { ThemeKey } from './themes';
import type { Favorite } from './favorites';

interface SiteInfo {
  selectedSites: Map<string, SiteData>;
  summarySite: SiteData | null;
  compareMode: boolean;
  setCompareMode: (value: boolean) => void;
  clearSelection: () => void;
  focusSites: (sites: SiteData[]) => void;
  goTo: (lat: number, lng: number) => void;
  conLoading: boolean;
  pinsActive: boolean;
  setPinsActive: (value: boolean) => void;
  pinCount: number;
  clearPins: () => void;
  statusFilter: Set<string>;
  setStatusFilter: (s: Set<string>) => void;
  timeFilter: TimeKey;
  setTimeFilter: (t: TimeKey) => void;
  removeLastPin: () => void;
  outlinedAcres: number | null;
  theme: ThemeKey;
  setTheme: (t: ThemeKey) => void;
  favorites: Favorite[];
  isFavorite: (id: string) => boolean;
  toggleFavorite: (id: string, name: string) => void;
  openFavorite: (id: string) => void;
}

export function Spilloverlay({
  selectedSites,
  summarySite,
  compareMode,
  setCompareMode,
  clearSelection,
  focusSites,
  goTo,
  conLoading,
  pinsActive,
  setPinsActive,
  pinCount,
  clearPins,
  statusFilter,
  setStatusFilter,
  timeFilter,
  setTimeFilter,
  removeLastPin,
  outlinedAcres,
  theme,
  setTheme,
  favorites,
  isFavorite,
  toggleFavorite,
  openFavorite,
}: SiteInfo) {
  const [uiHidden, setUiHidden] = useState(false);

  const canFocus = selectedSites.size > 0 || summarySite !== null;
  // the multi-selection wins; otherwise focus the site open in the summary
  const focusSelected = () =>
    focusSites(
      selectedSites.size > 0 ? [...selectedSites.values()] : summarySite ? [summarySite] : [],
    );

  return (
    <PanelProvider>
      <div
        className={uiHidden ? styles.uiHidden : undefined}
        style={{ width: '100%', height: '100%', pointerEvents: 'none', overflow: 'hidden' }}
      >
        <NewsFeed />
        <TitleBar
          compareMode={compareMode}
          setCompareMode={setCompareMode}
          selectedCount={selectedSites.size}
          clearSelection={clearSelection}
          focusSelected={focusSelected}
          goTo={goTo}
          canFocus={canFocus}
          pinsActive={pinsActive}
          setPinsActive={setPinsActive}
          pinCount={pinCount}
          clearPins={clearPins}
          statusFilter={statusFilter}
          setStatusFilter={setStatusFilter}
          timeFilter={timeFilter}
          setTimeFilter={setTimeFilter}
          removeLastPin={removeLastPin}
          theme={theme}
          setTheme={setTheme}
          favorites={favorites}
          openFavorite={openFavorite}
          toggleFavorite={toggleFavorite}
        />
        <button
          type="button"
          className={`${styles.hideTab} ${uiHidden ? styles.hideTabHidden : ''}`}
          onClick={() => setUiHidden(!uiHidden)}
          aria-expanded={!uiHidden}
          aria-label={uiHidden ? 'Show UI' : 'Hide UI'}
        >
          {uiHidden ? '▼' : '▲'}
        </button>
        <SiteSummary
          selectedSite={summarySite}
          conLoading={conLoading}
          isFavorite={isFavorite}
          toggleFavorite={toggleFavorite}
        />
        <SitesStatistics
          selectedSites={selectedSites}
          compareMode={compareMode}
          pinsActive={pinsActive}
          outlinedAcres={outlinedAcres}
          conLoading={conLoading}
          onSiteClick={(id) => {
            const s = selectedSites.get(id);
            if (s) focusSites([s]);
          }}
        />
      </div>
    </PanelProvider>
  );
}
