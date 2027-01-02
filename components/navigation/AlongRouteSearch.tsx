import React from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LiquidGlassSurface } from '../LiquidGlassSurface';
import type { AlongRoutePlace } from '../../navigation/alongRoute';
import { getPlaceOpenStatus } from '../../navigation/placeStatus';
import type { SearchPlace } from '../../navigation/types';

/**
 * 沿途搜尋面板（高德式）：導航中／路線規劃後，找路線前方的加油站、停車場、超商、充電站。
 * 結果由 NavigationScreen 以既有 POI 分類搜尋＋路線幾何過濾產生（見 navigation/alongRoute.ts），
 * 每筆顯示「前方 X 公里、偏離路線約 Y 公里」；可設為途經點（不中斷導航重算）或改為新目的地。
 * 不顯示繞行分鐘數——那要重算路線才知道，不編造。
 */

export interface AlongRouteCategory {
  label: string;
  query: string;
  categoryId: string;
  icon: string;
}

export const ALONG_ROUTE_CATEGORIES: AlongRouteCategory[] = [
  { label: '加油站', query: '加油站', categoryId: 'gas_station', icon: 'flame-outline' },
  { label: '停車場', query: '停車場', categoryId: 'parking', icon: 'car-outline' },
  { label: '超商', query: '便利商店', categoryId: 'convenience_store', icon: 'storefront-outline' },
  { label: '充電站', query: '充電站', categoryId: 'charging_station', icon: 'flash-outline' },
];

interface AlongRouteSearchProps {
  visible: boolean;
  isNight: boolean;
  /** 目前選的分類 label；null 代表尚未選（剛開啟） */
  activeCategoryLabel: string | null;
  loading: boolean;
  errorMessage: string | null;
  results: AlongRoutePlace[];
  /** 是否已達途經點上限（5 個） */
  waypointLimitReached: boolean;
  onSelectCategory: (cat: AlongRouteCategory) => void;
  onAddWaypoint: (place: SearchPlace) => void;
  onSetDestination: (place: SearchPlace) => void;
  onClose: () => void;
}

export const AlongRouteSearch: React.FC<AlongRouteSearchProps> = ({
  visible,
  isNight,
  activeCategoryLabel,
  loading,
  errorMessage,
  results,
  waypointLimitReached,
  onSelectCategory,
  onAddWaypoint,
  onSetDestination,
  onClose,
}) => {
  const titleColor = isNight ? '#F8FAFC' : '#151A20';
  const subColor = isNight ? '#94A3B8' : '#68707A';

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <View style={s.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} />
        <LiquidGlassSurface
          variant={isNight ? 'dark' : 'light'}
          borderRadius={28}
          style={s.sheet}
          contentStyle={{ padding: 18, gap: 12 }}
        >
          <View style={s.headerRow}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
              <Ionicons name="git-branch-outline" size={17} color="#E86A17" />
              <Text style={[s.title, { color: titleColor }]}>沿途搜尋</Text>
            </View>
            <TouchableOpacity onPress={onClose} accessibilityLabel="關閉沿途搜尋" hitSlop={8}>
              <Ionicons name="close-circle" size={22} color={subColor} />
            </TouchableOpacity>
          </View>
          <Text style={[s.subtitle, { color: subColor }]}>
            找路線前方的地點，可加入途經點順路停靠，不中斷目前導航。
          </Text>

          <View style={{ flexDirection: 'row', gap: 8 }}>
            {ALONG_ROUTE_CATEGORIES.map((cat) => {
              const selected = activeCategoryLabel === cat.label;
              return (
                <TouchableOpacity
                  key={cat.categoryId}
                  activeOpacity={0.85}
                  onPress={() => onSelectCategory(cat)}
                  style={[
                    s.categoryChip,
                    {
                      borderColor: selected ? '#E86A17' : isNight ? 'rgba(255,255,255,0.14)' : '#E4DCCB',
                      backgroundColor: selected
                        ? 'rgba(232,106,23,0.14)'
                        : isNight
                        ? 'rgba(255,255,255,0.05)'
                        : 'rgba(255,240,246,0.7)',
                    },
                  ]}
                >
                  <Ionicons name={cat.icon as any} size={17} color={selected ? '#C7530A' : subColor} />
                  <Text style={[s.categoryLabel, { color: selected ? '#C7530A' : titleColor }]}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {loading ? (
            <View style={s.stateBox}>
              <ActivityIndicator color="#E86A17" />
              <Text style={[s.stateText, { color: subColor }]}>
                正在搜尋路線前方的{activeCategoryLabel || '地點'}…
              </Text>
            </View>
          ) : errorMessage ? (
            <View style={s.stateBox}>
              <Ionicons name="alert-circle-outline" size={20} color="#DC2626" />
              <Text style={[s.stateText, { color: subColor }]}>{errorMessage}</Text>
            </View>
          ) : activeCategoryLabel && results.length === 0 ? (
            <View style={s.stateBox}>
              <Ionicons name="search-outline" size={20} color={subColor} />
              <Text style={[s.stateText, { color: subColor }]}>
                路線前方附近暫無{activeCategoryLabel}，可換個分類或稍後再查。
              </Text>
            </View>
          ) : (
            <ScrollView style={s.resultList} showsVerticalScrollIndicator={false}>
              {results.map((item) => {
                const openStatus = getPlaceOpenStatus(item.place);
                return (
                  <View
                    key={item.place.id}
                    style={[
                      s.resultCard,
                      {
                        borderColor: isNight ? 'rgba(255,255,255,0.10)' : '#E4DCCB',
                        backgroundColor: isNight ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.72)',
                      },
                    ]}
                  >
                    <View style={{ flex: 1, gap: 2 }}>
                      <Text style={[s.resultName, { color: titleColor }]} numberOfLines={1}>
                        {item.place.name}
                      </Text>
                      <Text style={[s.resultMeta, { color: subColor }]} numberOfLines={1}>
                        前方 {item.aheadKm.toFixed(1)} 公里 · 偏離路線約{' '}
                        {item.detourKm < 0.1 ? '路邊' : `${item.detourKm.toFixed(1)} 公里`}
                        {openStatus.label ? ` · ${openStatus.label}` : ''}
                      </Text>
                      {!!item.place.address && (
                        <Text style={[s.resultAddr, { color: subColor }]} numberOfLines={1}>
                          {item.place.address}
                        </Text>
                      )}
                    </View>
                    <View style={{ gap: 6 }}>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        disabled={waypointLimitReached}
                        onPress={() => onAddWaypoint(item.place)}
                        style={[s.waypointBtn, waypointLimitReached && { opacity: 0.4 }]}
                      >
                        <Ionicons name="add-circle-outline" size={13} color="#FFFFFF" />
                        <Text style={s.waypointBtnText}>途經點</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => onSetDestination(item.place)}
                        style={s.destBtn}
                      >
                        <Text style={[s.destBtnText, { color: isNight ? '#FBC9A3' : '#C7530A' }]}>
                          改目的地
                        </Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                );
              })}
            </ScrollView>
          )}

          {waypointLimitReached && (
            <Text style={[s.footnote, { color: subColor }]}>
              已達途經點上限（5 個），請先移除既有停靠點再新增。
            </Text>
          )}
        </LiquidGlassSurface>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(59,21,37,0.38)',
    justifyContent: 'flex-end',
    padding: 12,
  },
  sheet: { maxHeight: '78%' },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  title: { fontSize: 16, fontWeight: '900' },
  subtitle: { fontSize: 12, fontWeight: '600' },
  categoryChip: {
    flex: 1,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingVertical: 9,
    alignItems: 'center',
    gap: 3,
  },
  categoryLabel: { fontSize: 13, fontWeight: '800' },
  stateBox: {
    alignItems: 'center',
    gap: 8,
    paddingVertical: 26,
  },
  stateText: { fontSize: 13, fontWeight: '600', textAlign: 'center' },
  resultList: { maxHeight: 360 },
  resultCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderWidth: 1,
    borderRadius: 16,
    padding: 12,
    marginBottom: 8,
  },
  resultName: { fontSize: 15, fontWeight: '800' },
  resultMeta: { fontSize: 12, fontWeight: '700' },
  resultAddr: { fontSize: 11, fontWeight: '600' },
  waypointBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: '#E86A17',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  waypointBtnText: { color: '#FFFFFF', fontSize: 12, fontWeight: '800' },
  destBtn: {
    alignItems: 'center',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 5,
  },
  destBtnText: { fontSize: 12, fontWeight: '800' },
  footnote: { fontSize: 11, fontWeight: '600' },
});
