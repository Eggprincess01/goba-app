import React from 'react';
import { Alert, Image, Text, TouchableOpacity, View } from 'react-native';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { styles } from '../styles/theme';
import { AccountPrefs, FuelPref, MapCategory, TabType } from '../types';
import { LiveAqi, LiveOilPrices, LiveWeather, RegionInfo } from '../services/api';

interface HomeTabProps {
  region: RegionInfo;
  weather: LiveWeather | null;
  aqi: LiveAqi | null;
  oilPrices: LiveOilPrices | null;
  loadingLive: boolean;
  liveError: string | null;
  prefs: AccountPrefs;
  onRefresh: () => void;
  onOpenRegionModal: () => void;
  onSelectTab: (tab: TabType) => void;
  onOpenMapSearch: () => void;
  onOpenMapWithCategory: (cat: MapCategory) => void;
  onOpenExamModal: () => void;
  onOpenPlateModal: () => void;
}

export function HomeTab({
  region,
  weather,
  aqi,
  oilPrices,
  loadingLive,
  liveError,
  prefs,
  onRefresh,
  onOpenRegionModal,
  onSelectTab,
  onOpenMapSearch,
  onOpenMapWithCategory,
  onOpenExamModal,
  onOpenPlateModal,
}: HomeTabProps) {
  const homePoiCategories: { label: string; icon: string; color: string; bg: string; category: MapCategory }[] = [
    { label: '美食', icon: 'restaurant', color: '#EA580C', bg: '#FFEDD5', category: 'restaurant' },
    { label: '加油站', icon: 'flame', color: '#F97316', bg: '#FFEDD5', category: 'gas_station' },
    { label: '停車場', icon: 'car', color: '#2563EB', bg: '#DBEAFE', category: 'parking' },
    { label: '充電站', icon: 'flash', color: '#0891B2', bg: '#CFFAFE', category: 'charging_station' },
    { label: '超商', icon: 'storefront', color: '#0F766E', bg: '#CCFBF1', category: 'convenience_store' },
    { label: 'YouBike', icon: 'bicycle', color: '#D97706', bg: '#FEF3C7', category: 'youbike' },
    { label: '捷運', icon: 'train', color: '#2563EB', bg: '#DBEAFE', category: 'transit_station' },
    { label: '醫院', icon: 'medkit', color: '#DC2626', bg: '#FEE2E2', category: 'hospital' },
  ];

  const homeQuickActions = [
    { label: '我的車庫', icon: 'car-sport', color: '#EC4899', bg: '#FCE7F3', onPress: () => onSelectTab('garage') },
    {
      label: '油價查詢',
      icon: 'flame',
      color: '#F97316',
      bg: '#FFEDD5',
      onPress: () =>
        Alert.alert(
          `台灣中油官方牌價${oilPrices?.updateDate ? `（${oilPrices.updateDate}）` : ''}`,
          `92 無鉛：$${oilPrices?.price92 || '--'} / 公升\n95 無鉛：$${oilPrices?.price95 || '--'} / 公升\n98 無鉛：$${oilPrices?.price98 || '--'} / 公升\n超級柴油：$${oilPrices?.priceDiesel || '--'} / 公升`
        ),
    },
    {
      label: '天氣資訊',
      icon: 'partly-sunny',
      color: '#0EA5E9',
      bg: '#E0F2FE',
      onPress: () =>
        Alert.alert(
          `${region.name} 即時氣象`,
          `目前氣溫：${weather?.temp ?? '--'}°C（${weather?.desc ?? '讀取中'}）\n今日高低溫：${weather?.high ?? '--'}°C / ${weather?.low ?? '--'}°C\n降雨機率：${weather?.rainProb ?? '--'}%\n相對濕度：${weather?.humidity ?? '--'}%\n風速：${weather?.windSpeed ?? '--'} km/h\n空氣品質 AQI：${aqi?.usAqi ?? '--'}（${aqi?.label ?? '--'}）`
        ),
    },
    { label: '即時路況', icon: 'navigate-circle', color: '#F43F5E', bg: '#FFE4E6', onPress: () => onOpenMapWithCategory('traffic') },
    { label: '考照服務', icon: 'card', color: '#3B82F6', bg: '#DBEAFE', onPress: onOpenExamModal },
    { label: '車牌服務', icon: 'pricetag', color: '#DB2777', bg: '#FCE7F3', onPress: onOpenPlateModal },
    { label: '停車資訊', icon: 'location', color: '#2563EB', bg: '#DBEAFE', onPress: () => onOpenMapWithCategory('parking') },
    { label: '更多服務', icon: 'ellipsis-horizontal-circle', color: '#A855F7', bg: '#F3E8FF', onPress: () => onSelectTab('services') },
  ] as const;

  return (
    <View style={styles.sectionStack}>
      {liveError ? (
        <View style={styles.errorBanner}>
          <Text style={styles.errorBannerText}>⚠️ {liveError}</Text>
          <TouchableOpacity style={styles.errorRetryBtn} onPress={onRefresh}>
            <Text style={styles.errorRetryText}>重試</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {/* 高德式頂部搜尋列：點了進地圖搜尋專頁（可搜地點、商店、門牌） */}
      <TouchableOpacity activeOpacity={0.88} onPress={onOpenMapSearch} accessibilityLabel="搜尋地點">
        <BlurView
          intensity={70}
          tint="light"
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: 9,
            borderRadius: 999,
            paddingHorizontal: 16,
            paddingVertical: 13,
            borderWidth: 1.2,
            borderColor: 'rgba(255,255,255,0.92)',
            backgroundColor: 'rgba(255,255,255,0.72)',
            shadowColor: '#EC4899',
            shadowOffset: { width: 0, height: 6 },
            shadowOpacity: 0.14,
            shadowRadius: 14,
            elevation: 4,
          }}
        >
          <Ionicons name="search" size={18} color="#DB2777" />
          <Text style={{ flex: 1, fontSize: 15, fontWeight: '600', color: '#7C6270' }} numberOfLines={1}>
            搜尋地點、商店或地址
          </Text>
          <View
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: 3,
              backgroundColor: '#EC4899',
              borderRadius: 999,
              paddingHorizontal: 10,
              paddingVertical: 5,
            }}
          >
            <Ionicons name="navigate" size={12} color="#FFFFFF" />
            <Text style={{ fontSize: 12, fontWeight: '800', color: '#FFFFFF' }}>路線</Text>
          </View>
        </BlurView>
      </TouchableOpacity>

      {/* 分類快捷入口：8 分類完整呈現，點了進地圖分類清單 */}
      <View style={styles.quickGrid}>
        {homePoiCategories.map((item) => (
          <TouchableOpacity
            key={item.category}
            style={styles.quickTileWrapper}
            activeOpacity={0.78}
            onPress={() => onOpenMapWithCategory(item.category)}
            accessibilityLabel={`搜尋附近${item.label}`}
          >
            <BlurView intensity={55} tint="light" style={styles.quickTileGlass}>
              <View style={[styles.quickIconBox, { backgroundColor: item.bg }]}>
                <Ionicons name={item.icon as any} size={23} color={item.color} />
              </View>
              <Text style={styles.quickTileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{item.label}</Text>
            </BlurView>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.heroBannerImageWrap}>
        <Image
          source={require('../assets/hero-banner.jpg')}
          style={styles.heroBannerImage}
          resizeMode="cover"
        />
      </View>

      <View style={styles.quickGrid}>
        {homeQuickActions.map((item) => (
          <TouchableOpacity
            key={item.label}
            style={styles.quickTileWrapper}
            activeOpacity={0.78}
            onPress={item.onPress}
          >
            <BlurView intensity={55} tint="light" style={styles.quickTileGlass}>
              <View style={[styles.quickIconBox, { backgroundColor: item.bg }]}>
                <Ionicons name={item.icon as any} size={23} color={item.color} />
              </View>
              <Text style={styles.quickTileLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{item.label}</Text>
            </BlurView>
          </TouchableOpacity>
        ))}
      </View>

      <View style={styles.sectionHeaderRow}>
        <Text style={styles.sectionTitle}>今日資訊</Text>
        <TouchableOpacity style={styles.refreshBtn} onPress={onRefresh} disabled={loadingLive}>
          <Ionicons name="refresh" size={13} color="#9D174D" />
          <Text style={styles.refreshText}>
            {loadingLive ? '同步中...' : `更新 ${weather?.updatedAt || '--:--'}`}
          </Text>
        </TouchableOpacity>
      </View>

      <TouchableOpacity activeOpacity={0.85} onPress={onOpenRegionModal}>
        <BlurView intensity={65} tint="light" style={styles.glassCard}>
          <View style={styles.weatherRow}>
            <View style={[styles.weatherLeft, { flex: 1, minWidth: 0 }]}>
              <View style={styles.weatherIconCircle}>
                <Ionicons
                  name={(weather?.icon as any) || 'partly-sunny'}
                  size={36}
                  color={weather?.icon === 'rainy' ? '#3B82F6' : '#F59E0B'}
                />
              </View>
              <View style={{ marginLeft: 12, flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                  <Ionicons name={region.isGps ? 'navigate' : 'location'} size={12} color="#DB2777" />
                  <Text style={styles.weatherLocation} numberOfLines={1}>{region.name} ▾</Text>
                </View>
                <Text style={styles.weatherTemp}>{weather ? `${weather.temp}°C` : '--°C'}</Text>
                <Text style={styles.weatherDesc} numberOfLines={1}>
                  {weather ? `${weather.desc} • 濕度 ${weather.humidity}%` : '即時氣象載入中...'}
                </Text>
              </View>
            </View>
            <View style={styles.weatherRight}>
              <Text style={styles.weatherHiLo}>
                <Text style={{ color: '#EF4444', fontWeight: '700' }}>↑ {weather?.high ?? '--'}°C</Text>
                {'  '}
                <Text style={{ color: '#3B82F6', fontWeight: '700' }}>↓ {weather?.low ?? '--'}°C</Text>
              </Text>
              <View style={styles.rainRow}>
                <Ionicons name="water" size={13} color="#3B82F6" />
                <Text style={styles.rainText}>降雨機率 {weather?.rainProb ?? '--'}%</Text>
              </View>
              {aqi && (
                <Text style={{ fontSize: 11, fontWeight: '700', color: aqi.color }}>
                  AQI {aqi.usAqi} {aqi.label}
                </Text>
              )}
            </View>
          </View>
        </BlurView>
      </TouchableOpacity>

      <BlurView intensity={65} tint="light" style={styles.glassCard}>
        <View style={styles.oilHeaderRow}>
          <Text style={styles.oilCardTitle}>
            今日油價 (中油官方{oilPrices?.updateDate ? ` ${oilPrices.updateDate}` : ''})
          </Text>
          <Text style={styles.oilUnit}>元/公升</Text>
        </View>
        <View style={styles.oilColumnsRow}>
          {[
            { key: '92' as FuelPref, label: '92 無鉛', val: oilPrices?.price92 || '--' },
            { key: '95' as FuelPref, label: '95 無鉛', val: oilPrices?.price95 || '--' },
            { key: '98' as FuelPref, label: '98 無鉛', val: oilPrices?.price98 || '--' },
            { key: 'diesel' as FuelPref, label: '超柴', val: oilPrices?.priceDiesel || '--' },
          ].map((f, idx) => {
            const isPref = prefs.preferredFuel === f.key;
            return (
              <React.Fragment key={f.key}>
                {idx > 0 && <View style={styles.oilColDivider} />}
                <View style={styles.oilCol}>
                  <Text style={[styles.oilColLabel, isPref && { color: '#BE185D', fontWeight: '800' }]}>
                    {f.label}
                  </Text>
                  <Text style={[styles.oilColPrice, isPref && { color: '#BE185D' }]}>{f.val}</Text>
                </View>
              </React.Fragment>
            );
          })}
        </View>
      </BlurView>
    </View>
  );
}
