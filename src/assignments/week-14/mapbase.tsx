import { MapContainer, TileLayer, ZoomControl, useMap } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Polygons, SiteData } from './Polygons';
import { useEffect } from 'react';
import L from 'leaflet';
import { PinLayer } from './PinLayer';
import type { Pin } from './geo';
import type { TimeKey } from './filters';
//https://experience.arcgis.com/experience/69b43a291c364115962141077eab1bec#data_s=id%3AdataSource_2-Environmental_NJEMS_8402%3A2000&widget_8=active_datasource_id:dataSource_2,center:-8345301.289019154%2C4939561.8923708815%2C102100,scale:26000.57494296,level:14.560000000015508,rotation:0,viewpoint:%7B%22rotation%22%3A0%2C%22scale%22%3A26000.57494296%2C%22targetGeometry%22%3A%7B%22spatialReference%22%3A%7B%22latestWkid%22%3A3857%2C%22wkid%22%3A102100%7D%2C%22x%22%3A-8345301.289019154%2C%22y%22%3A4939561.8923708815%7D%7D,layer_visibility:%7B%22widget_8-dataSource_2%22%3A%7B%22widget_8-dataSource_2-19f14507863-layer-170%22%3Atrue%2C%22widget_8-dataSource_2-19f14507151-layer-169%22%3Atrue%2C%22widget_8-dataSource_2-Environmental_mon_4364%22%3Atrue%2C%22widget_8-dataSource_2-Environmental_2544%22%3Atrue%2C%22widget_8-dataSource_2-Environmental_mon_gw_1710%22%3Atrue%2C%22widget_8-dataSource_2-Environmental_mon_gw_1710_765%22%3Atrue%2C%22widget_8-dataSource_2-Environmental_mon_gw_3774%22%3Atrue%2C%22widget_8-dataSource_2-Environmental_NJEMS_5793%22%3Atrue%7D%7D&zoom_to_selection=true
// VERY VERY HELPFUL, main source of data, at least for superfunds -268
export interface FocusRequest {
  sites: SiteData[];
  nonce: number;
  point?: [number, number]; // [lat, lng]: pan here instead of fitting sites
}
interface MapInteractivity {
  setcurrentSelectedSite: (currentSelectedSite: SiteData) => void;
  setconLoading: (loading: boolean) => void;
  compareMode: boolean;
  selectedSites: Map<string, SiteData>;
  toggleSelectedSite: (site: SiteData) => void;
  currentSelectedSite: SiteData | null;
  focusRequest: FocusRequest | null;
  statusFilter: Set<string>;
  timeFilter: TimeKey;
  pinGroups: Pin[][];
  setPinGroups: (groups: Pin[][]) => void;
  activeGroup: number;
  setActiveGroup: (i: number) => void;
  pinsActive: boolean;
  onPinSelection: (enclosed: SiteData[]) => void;
  onHoverSite: (site: SiteData) => void;
  onHoverEnd: () => void;
  setAutoSite: (site: SiteData | null) => void;
  onContaminantsLoaded: () => void;
}

// zooms so the requested sites fill the middle 60% of the screen (20% padding per side)
function MapController({ focusRequest }: { focusRequest: FocusRequest | null }) {
  const map = useMap();
  useEffect(() => {
    if (!focusRequest) return;
    if (focusRequest.point) {
      map.flyTo(focusRequest.point, Math.max(map.getZoom(), 13));
      return;
    }
    let bounds: L.LatLngBounds | null = null;
    for (const site of focusRequest.sites) {
      const b = L.geoJSON(site.baseGeo as any).getBounds();
      bounds = bounds ? bounds.extend(b) : b;
    }
    if (!bounds || !bounds.isValid()) return;
    const size = map.getSize();
    const allpaddingpercent = 0.3;
    const px = size.x * allpaddingpercent;
    const py = size.y * allpaddingpercent;
    map.fitBounds(bounds, { paddingTopLeft: [px, py], paddingBottomRight: [px, py], maxZoom: 16 });
    // TODO understand
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusRequest]);
  return null;
}

export function MapBase({
  setcurrentSelectedSite,
  setconLoading,
  compareMode,
  selectedSites,
  toggleSelectedSite,
  currentSelectedSite,
  focusRequest,
  statusFilter,
  timeFilter,
  pinGroups,
  setPinGroups,
  activeGroup,
  setActiveGroup,
  pinsActive,
  onPinSelection,
  onHoverSite,
  onHoverEnd,
  setAutoSite,
  onContaminantsLoaded,
}: MapInteractivity) {
  return (
    <MapContainer
      center={[40.21887105614659, -74.75486710687716]}
      zoom={10}
      scrollWheelZoom={true}
      zoomControl={false}
      style={{
        width: '100%',
        height: '100%',
        cursor: compareMode && pinsActive ? "url('/spillovercursor.png') 16 16, crosshair" : 'auto',
      }}
      preferCanvas={true}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
      />
      <Polygons
        setcurrentSelectedSite={setcurrentSelectedSite}
        setconLoading={setconLoading}
        compareMode={compareMode}
        selectedSites={selectedSites}
        toggleSelectedSite={toggleSelectedSite}
        currentSelectedSite={currentSelectedSite}
        focusRequest={focusRequest}
        statusFilter={statusFilter}
        timeFilter={timeFilter}
        pinGroups={pinGroups}
        pinsActive={pinsActive}
        onPinSelection={onPinSelection}
        onHoverSite={onHoverSite}
        onHoverEnd={onHoverEnd}
        setAutoSite={setAutoSite}
        onContaminantsLoaded={onContaminantsLoaded}
      />
      <PinLayer
        active={compareMode && pinsActive}
        groups={pinGroups}
        setGroups={setPinGroups}
        activeGroup={activeGroup}
        setActiveGroup={setActiveGroup}
      />
      <MapController focusRequest={focusRequest} />
      <ZoomControl position="bottomright" />
    </MapContainer>
  );
}
