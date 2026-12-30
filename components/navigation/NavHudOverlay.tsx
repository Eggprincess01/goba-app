import React from 'react';
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ManeuverArrowIcon } from '../ManeuverArrowIcon';
import { JunctionLaneDiagramCard, LaneGuidanceBar } from './LaneGuidance';
import { shouldShowLaneGuidance } from '../../navigation/laneGuidance';
import {
  formatDistanceMetersZh,
  getHighwayCruisePrompt,
  getShortManeuverActionZh,
} from '../../navigation/navEngine';
import {
  NavCommandState,
  NavigationPhase,
  RouteManeuver,
  VoiceGuidanceMode,
} from '../../navigation/types';
import { type ActiveSpeedCameraAlert } from './SpeedCameraAlertBanner';

interface NavHudOverlayProps {
  nextManeuver: RouteManeuver | null;
  thenManeuver: RouteManeuver | null;
  fallbackFirstManeuver: RouteManeuver | null;
  distanceToNextTurnMeters: number;
  speedKmh: number;
  phase: NavigationPhase;
  commandState: NavCommandState;
  remainingTrafficSignalCount: number | null;
  routeTrafficSignalCount: number;
  distanceToNextTrafficSignalMeters: number | null;
  headingUnverified: boolean;
  gpsSignalLost: boolean;
  gpsWeakSignal: boolean;
  gpsAccuracyMeters: number | null;
  rerouteOfflinePending: boolean;
  isSimulating: boolean;
  bgLocationActive: boolean;
  voiceEnabled: boolean;
  voiceMode?: VoiceGuidanceMode;
  isNight?: boolean;
  activeCameraAlert?: ActiveSpeedCameraAlert | null;
  onToggleVoice: () => void;
  onCycleVoiceMode?: () => void;
  onRetryOfflineReroute: () => void;
}

/**
 * V3 高德風格導航 HUD 看板：
 * - 頂部大型深色轉向提示卡片（支援國道長距巡航提示時機）
 * - 左側獨立即時車速圓徽章（km/h）
 * - 複雜路口／交流道放大指引卡片
 */
export const NavHudOverlay: React.FC<NavHudOverlayProps> = React.memo(
  ({
    nextManeuver,
    thenManeuver,
    fallbackFirstManeuver,
    distanceToNextTurnMeters,
    speedKmh,
    phase,
    commandState,
    headingUnverified,
    gpsSignalLost,
    gpsWeakSignal,
    gpsAccuracyMeters,
    rerouteOfflinePending,
    isSimulating,
    voiceEnabled,
    voiceMode,
    isNight = false,
    activeCameraAlert = null,
    onToggleVoice,
    onCycleVoiceMode,
    onRetryOfflineReroute,
  }) => {
    const activeManeuver = nextManeuver ?? fallbackFirstManeuver;
    const cruiseState = getHighwayCruisePrompt(activeManeuver, distanceToNextTurnMeters);
    const effectiveVoiceMode: VoiceGuidanceMode = voiceMode ?? (voiceEnabled ? 'detailed' : 'mute');
    const voiceModeShort = effectiveVoiceMode === 'detailed' ? '詳' : effectiveVoiceMode === 'concise' ? '簡' : '靜';
    const verifiedSpeedLimit =
      typeof activeManeuver?.speedLimitKmh === 'number' && activeManeuver.speedLimitKmh > 0
        ? activeManeuver.speedLimitKmh
        : null;
    const isOverspeed = verifiedSpeedLimit !== null && speedKmh > verifiedSpeedLimit + 8;
    const showVoiceOrWarning =
      headingUnverified || gpsSignalLost || gpsWeakSignal || rerouteOfflinePending || isSimulating || phase === 'paused';

    // 高德式一行指示：大箭頭 + 距離數字 + 單位 + 路名。
    // 路名優先取 streetNames/signToward；缺失時從指令句剝掉動作詞，避免整句塞進路名欄又重複一行。
    const stripActionPrefix = (text: string) =>
      text
        .replace(
          /^(向右急轉|向左急轉|向右微轉|向左微轉|右轉|左轉|直行|靠右行駛|靠左行駛|靠右|靠左|迴轉|匯入主線|上匝道|下交流道|進入|駛入|駛向|前往)+\s*/,
          ''
        )
        .replace(/[。．.]$/, '')
        .trim();
    const displayRoadName = cruiseState.isCruise
      ? cruiseState.targetRoadName
      : activeManeuver?.streetNames?.[0] ||
        activeManeuver?.signToward ||
        stripActionPrefix(cruiseState.headline) ||
        '前方路口';
    const distanceLabel = formatDistanceMetersZh(distanceToNextTurnMeters);
    const distanceMatch = distanceLabel.match(/^([\d.]+)\s*(公里|公尺)$/);
    const distanceValue = distanceMatch ? distanceMatch[1] : distanceLabel;
    const distanceUnit = distanceMatch ? (distanceMatch[2] === '公里' ? 'km' : 'm') : '';

    const pillStyle = [s.hudPill, !isNight && s.hudPillLight];
    const tagTextStyle = [s.hudTagText, !isNight && s.hudTagTextLight];

    return (
      <View style={{ gap: 8 }}>
        {/* 頂部大型轉向提示卡片（對齊高德導航結構，支援日間白/夜間黑雙色） */}
        <View style={[s.amapTopCard, !isNight && s.amapTopCardLight]}>
          <View style={s.navHudMain}>
            <ManeuverArrowIcon
              type={cruiseState.arrowType}
              size={46}
              color={isNight ? '#FFFFFF' : '#0F172A'}
            />
            <View style={{ flex: 1, flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
              <Text style={[s.navHudDistance, !isNight && { color: '#0F172A' }]} maxFontSizeMultiplier={1.1}>
                {distanceValue}
                {distanceUnit ? (
                  <Text style={[s.navHudDistanceUnit, !isNight && { color: '#94A3B8' }]}>
                    {distanceUnit}
                  </Text>
                ) : null}
              </Text>
              <Text
                style={[s.navHudRoadName, !isNight && { color: '#1E293B' }]}
                numberOfLines={1}
                adjustsFontSizeToFit
                minimumFontScale={0.65}
                maxFontSizeMultiplier={1.1}
              >
                {displayRoadName}
              </Text>
            </View>

            <TouchableOpacity
              style={[s.voiceQuickBtn, !isNight && { backgroundColor: 'rgba(236, 72, 153, 0.12)' }]}
              onPress={onCycleVoiceMode ?? onToggleVoice}
              activeOpacity={0.75}
              accessibilityLabel="切換語音播報模式"
            >
              <Ionicons
                name={
                  effectiveVoiceMode === 'mute'
                    ? 'volume-mute'
                    : effectiveVoiceMode === 'concise'
                    ? 'volume-medium'
                    : 'volume-high'
                }
                size={17}
                color={effectiveVoiceMode === 'mute' ? '#94A3B8' : isNight ? '#F9A8D4' : '#DB2777'}
              />
              <Text
                style={{
                  fontSize: 9,
                  fontWeight: '800',
                  color: effectiveVoiceMode === 'mute' ? '#94A3B8' : isNight ? '#F9A8D4' : '#DB2777',
                  marginTop: -2,
                }}
              >
                {voiceModeShort}
              </Text>
            </TouchableOpacity>
          </View>

          {cruiseState.isCruise && phase !== 'off_route_recalculating' && (
            <View style={[s.thenStrip, !isNight && { backgroundColor: 'rgba(241, 245, 249, 0.92)' }]}>
              <Text style={[s.thenText, !isNight && { color: '#334155' }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {cruiseState.headline}
              </Text>
            </View>
          )}
          {phase === 'off_route_recalculating' ? (
            <View style={s.rerouteStrip}>
              <ActivityIndicator size="small" color="#FEF3C7" />
              <Text style={s.rerouteStripText} maxFontSizeMultiplier={1.2}>
                已偏離路線，正在重新規劃...
              </Text>
            </View>
          ) : !cruiseState.isCruise && thenManeuver ? (
            <View style={[s.thenStrip, !isNight && { backgroundColor: 'rgba(241, 245, 249, 0.92)' }]}>
              <Text style={[s.thenLabel, !isNight && { color: '#DB2777' }]} maxFontSizeMultiplier={1.2}>
                接著
              </Text>
              <ManeuverArrowIcon type={thenManeuver.type} size={15} color={isNight ? '#F472B6' : '#DB2777'} />
              <Text style={[s.thenText, !isNight && { color: '#334155' }]} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                {getShortManeuverActionZh(thenManeuver)}
                {thenManeuver.streetNames?.[0] ? ` ${thenManeuver.streetNames[0]}` : ''}
              </Text>
            </View>
          ) : null}
        </View>

        {/* 車道引導：複雜路口顯示車道示意圖，一般路口顯示車道箭頭列/靠邊提示 */}
        {!cruiseState.isCruise &&
          nextManeuver &&
          phase !== 'off_route_recalculating' &&
          (() => {
            const laneVisibility = shouldShowLaneGuidance(
              nextManeuver,
              distanceToNextTurnMeters,
              speedKmh
            );
            if (!laneVisibility.show) return null;
            return laneVisibility.showDiagram ? (
              <JunctionLaneDiagramCard
                maneuver={nextManeuver}
                distanceMeters={distanceToNextTurnMeters}
              />
            ) : (
              <LaneGuidanceBar maneuver={nextManeuver} isNight={isNight} />
            );
          })()}

        {/* 左側獨立即時車速圓徽章（有測速預警時自動切換紅框測速樣式） + 精簡測速提示 + 必要狀態提示 */}
        <View style={s.subHudRow}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <View
              style={[
                s.speedCircleBadge,
                !isNight && s.speedCircleBadgeLight,
                activeCameraAlert && {
                  borderColor: '#DC2626',
                  borderWidth: 4,
                  backgroundColor: activeCameraAlert.isOverspeed
                    ? '#FEE2E2'
                    : isNight
                    ? 'rgba(15, 23, 42, 0.96)'
                    : '#FFFFFF',
                },
                isOverspeed && { borderColor: '#EF4444' },
              ]}
            >
              <Text
                style={[
                  s.speedValueText,
                  !isNight && { color: '#0F172A' },
                  activeCameraAlert?.isOverspeed && { color: '#DC2626' },
                  isOverspeed && { color: isNight ? '#FCA5A5' : '#DC2626' },
                ]}
              >
                {Math.max(0, Math.round(speedKmh))}
              </Text>
              <Text style={[s.speedUnitText, !isNight && { color: '#64748B' }]}>km/h</Text>
            </View>

            {verifiedSpeedLimit !== null && (
              <View
                style={{
                  width: 54,
                  height: 54,
                  borderRadius: 27,
                  backgroundColor: '#FFFFFF',
                  borderWidth: 5,
                  borderColor: '#DC2626',
                  alignItems: 'center',
                  justifyContent: 'center',
                  shadowColor: '#000',
                  shadowOpacity: 0.28,
                  shadowRadius: 5,
                  elevation: 5,
                }}
                accessibilityLabel={`限速 ${verifiedSpeedLimit} 公里`}
              >
                <Text style={{ fontSize: 19, fontWeight: '900', color: '#0F172A', includeFontPadding: false, lineHeight: 21 }}>
                  {verifiedSpeedLimit}
                </Text>
                <Text style={{ fontSize: 8, fontWeight: '800', color: '#DC2626', includeFontPadding: false, marginTop: -2 }}>
                  限速
                </Text>
              </View>
            )}

            {activeCameraAlert && (
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: 5,
                  backgroundColor: activeCameraAlert.isOverspeed
                    ? 'rgba(220, 38, 38, 0.94)'
                    : 'rgba(15, 23, 42, 0.88)',
                  paddingHorizontal: 9,
                  paddingVertical: 5,
                  borderRadius: 14,
                  borderWidth: 1.5,
                  borderColor: activeCameraAlert.isOverspeed ? '#FCA5A5' : '#EF4444',
                }}
              >
                <Ionicons name="camera" size={12} color="#FFFFFF" />
                <Text style={{ fontSize: 11.5, fontWeight: '800', color: '#FFFFFF' }}>
                  {activeCameraAlert.camera.camera_type === 'section'
                    ? '區間'
                    : activeCameraAlert.camera.camera_type === 'tech_enforcement'
                    ? '科技'
                    : '測速'}{' '}
                  {Math.round(activeCameraAlert.distanceM)}m
                  {activeCameraAlert.camera.speed_limit_kmh
                    ? ` · 限${activeCameraAlert.camera.speed_limit_kmh}`
                    : ''}
                </Text>
              </View>
            )}
          </View>

          {showVoiceOrWarning && (
            <View style={s.hudMetaRow}>
              {headingUnverified && (
                <View style={pillStyle}>
                  <Ionicons name="warning" size={12} color="#F59E0B" />
                  <Text style={tagTextStyle}>迴轉限制資料不足，請依現場標誌行駛</Text>
                </View>
              )}
              {phase === 'paused' && (
                <View style={pillStyle}>
                  <View style={[s.statusDot, { backgroundColor: '#F59E0B' }]} />
                  <Text style={tagTextStyle}>導航已暫停</Text>
                </View>
              )}
              {gpsSignalLost && (
                <View style={pillStyle}>
                  <View style={[s.statusDot, { backgroundColor: '#EF4444' }]} />
                  <Text style={tagTextStyle}>GPS 訊號中斷，等待恢復...</Text>
                </View>
              )}
              {!gpsSignalLost && gpsWeakSignal && (
                <View style={pillStyle}>
                  <View style={[s.statusDot, { backgroundColor: '#F59E0B' }]} />
                  <Text style={tagTextStyle}>
                    GPS 精度較弱 (±{Math.round(gpsAccuracyMeters ?? 50)}m)
                  </Text>
                </View>
              )}
              {rerouteOfflinePending && (
                <TouchableOpacity style={pillStyle} onPress={onRetryOfflineReroute}>
                  <Ionicons name="refresh" size={12} color="#F59E0B" />
                  <Text style={tagTextStyle}>網路恢復後點此重算</Text>
                </TouchableOpacity>
              )}
              {isSimulating && (
                <View style={pillStyle}>
                  <View style={[s.statusDot, { backgroundColor: '#EC4899' }]} />
                  <Text style={tagTextStyle}>模擬導航 ({commandState})</Text>
                </View>
              )}
            </View>
          )}
        </View>
      </View>
    );
  }
);

const s = StyleSheet.create({
  amapTopCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.14)',
    shadowColor: '#3B1525',
    shadowOpacity: 0.16,
    shadowRadius: 16,
    elevation: 6,
    overflow: 'hidden',
  },
  amapTopCardLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderColor: 'rgba(15, 23, 42, 0.10)',
    shadowOpacity: 0.14,
  },
  navHudMain: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    gap: 14,
  },
  navHudDistance: {
    fontSize: 42,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
    color: '#FFFFFF',
    letterSpacing: -1,
    lineHeight: 46,
  },
  navHudDistanceUnit: {
    fontSize: 19,
    fontWeight: '700',
    color: '#94A3B8',
  },
  navHudRoadName: {
    flex: 1,
    fontSize: 21,
    fontWeight: '800',
    color: '#F8FAFC',
  },
  voiceQuickBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  thenStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(255,255,255,0.07)',
    paddingHorizontal: 18,
    paddingVertical: 6,
  },
  thenLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: '#F472B6',
  },
  thenText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#E2E8F0',
  },
  rerouteStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: 'rgba(217, 119, 6, 0.35)',
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  rerouteStripText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#FEF3C7',
  },
  subHudRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: 8,
  },
  speedCircleBadge: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: 'rgba(15, 23, 42, 0.90)',
    borderWidth: 1.5,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 6,
  },
  speedCircleBadgeLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.95)',
    borderColor: 'rgba(15, 23, 42, 0.12)',
    shadowOpacity: 0.14,
  },
  speedValueText: {
    fontSize: 22,
    fontWeight: '900',
    color: '#FFFFFF',
    lineHeight: 24,
  },
  speedUnitText: {
    fontSize: 10,
    fontWeight: '700',
    color: '#94A3B8',
    marginTop: 1,
  },
  hudMetaRow: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: 6,
    flexWrap: 'wrap',
  },
  hudPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
    borderRadius: 12,
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.12)',
  },
  hudPillLight: {
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderColor: 'rgba(15, 23, 42, 0.10)',
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 4,
    elevation: 2,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  hudTagText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#F9FAFB',
  },
  hudTagTextLight: {
    color: '#1E293B',
  },
});
