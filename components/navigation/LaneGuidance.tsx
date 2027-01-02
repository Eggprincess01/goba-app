import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LaneDirection, RouteManeuver } from '../../navigation/types';
import {
  buildLaneGuidance,
  laneSourceLabelZh,
  LaneGuidanceModel,
} from '../../navigation/laneGuidance';
import { formatDistanceMetersZh } from '../../navigation/navEngine';
import { ManeuverArrowIcon } from '../ManeuverArrowIcon';

/**
 * 車道引導 UI：
 * - LaneGuidanceBar：接近路口時的車道箭頭列（建議車道高亮、其他淡化）
 * - JunctionLaneDiagramCard：複雜路口/交流道的車道示意圖（標明「示意」，
 *   不是高德真車道級圖資；車道數/方向只在有真實資料時繪製）
 * 沒有車道資料時只顯示靠左/靠右文字提示，不畫假車道。
 */

const RECOMMENDED_COLOR = '#34D399';
const DIM_COLOR = 'rgba(255,255,255,0.38)';

function directionRotation(dir: LaneDirection): number {
  switch (dir) {
    case 'sharp_left':
      return -100;
    case 'left':
      return -90;
    case 'slight_left':
    case 'merge_to_left':
      return -40;
    case 'slight_right':
    case 'merge_to_right':
      return 40;
    case 'right':
      return 90;
    case 'sharp_right':
      return 100;
    default:
      return 0;
  }
}

const LaneDirectionArrow: React.FC<{
  directions: LaneDirection[];
  fallbackType: number;
  recommended: boolean;
  size: number;
}> = ({ directions, fallbackType, recommended, size }) => {
  const color = recommended ? RECOMMENDED_COLOR : DIM_COLOR;
  if (directions.length === 0) {
    // 方向未知（只有車道數）：建議車道顯示 maneuver 箭頭，其他顯示淡直行箭頭
    return (
      <ManeuverArrowIcon type={recommended ? fallbackType : 8} size={size} color={color} />
    );
  }
  const shown = directions.filter((d) => d !== 'none').slice(0, 2);
  if (shown.length === 0) {
    return <Ionicons name="remove" size={size} color={color} />;
  }
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}>
      {shown.map((dir, idx) =>
        dir === 'uturn' ? (
          <Ionicons
            key={idx}
            name="reload"
            size={size * 0.85}
            color={color}
            style={{ transform: [{ scaleX: -1 }] }}
          />
        ) : (
          <View key={idx} style={{ transform: [{ rotate: `${directionRotation(dir)}deg` }] }}>
            <Ionicons name="arrow-up" size={size} color={color} />
          </View>
        )
      )}
    </View>
  );
};

interface LaneGuidanceBarProps {
  maneuver: RouteManeuver;
  isNight?: boolean;
}

/** 頂部指示卡下方的車道箭頭列；無車道資料時退化為靠邊提示膠囊 */
export const LaneGuidanceBar: React.FC<LaneGuidanceBarProps> = ({ maneuver, isNight = false }) => {
  const model = buildLaneGuidance(maneuver);
  if (!model) return null;

  if (model.lanes.length === 0) {
    return (
      <View style={[s.hintPill, !isNight && s.hintPillLight]}>
        <ManeuverArrowIcon
          type={maneuver.type}
          size={18}
          color={isNight ? RECOMMENDED_COLOR : '#059669'}
        />
        <Text style={[s.hintText, !isNight && { color: '#1E293B' }]}>{model.hintText}</Text>
        <Text style={[s.hintSource, !isNight && { color: '#94A3B8' }]}>推導提示</Text>
      </View>
    );
  }

  return (
    <View style={[s.barCard, !isNight && s.barCardLight]}>
      <View style={s.barLaneRow}>
        {model.lanes.map((lane, idx) => {
          const recommended = model.recommendedIndexes.includes(idx);
          return (
            <View
              key={idx}
              style={[
                s.barLaneSlot,
                recommended && s.barLaneSlotActive,
                idx < model.lanes.length - 1 && s.barLaneDivider,
                !isNight && idx < model.lanes.length - 1 && { borderRightColor: 'rgba(15,23,42,0.12)' },
              ]}
            >
              <LaneDirectionArrow
                directions={lane.directions}
                fallbackType={maneuver.type}
                recommended={recommended}
                size={22}
              />
            </View>
          );
        })}
      </View>
      <Text style={[s.barHintText, !isNight && { color: '#334155' }]} numberOfLines={1}>
        {model.hintText}
        {model.source === 'lane_count' ? '（建議位置為推導）' : ''}
      </Text>
    </View>
  );
};

interface JunctionLaneDiagramCardProps {
  maneuver: RouteManeuver;
  distanceMeters: number;
}

/**
 * 路口車道示意圖：路面 + 車道分隔虛線 + 每車道箭頭 + 路線帶穿過建議車道。
 * 無車道資料時只畫左右分岔示意（不虛構車道數），並標明「示意」與資料來源。
 */
export const JunctionLaneDiagramCard: React.FC<JunctionLaneDiagramCardProps> = ({
  maneuver,
  distanceMeters,
}) => {
  const model: LaneGuidanceModel | null = buildLaneGuidance(maneuver);
  if (!model) return null;

  const isExit = [17, 18, 19, 20, 21].includes(maneuver.type);
  const roadLabel = maneuver.signToward || maneuver.streetNames?.[0] || null;
  const sideLeft = [14, 15, 16, 19, 21, 24, 12, 13].includes(maneuver.type);

  return (
    <View style={s.diagramCard}>
      <View style={[s.diagramHeader, isExit ? s.diagramHeaderHighway : s.diagramHeaderUrban]}>
        <View style={s.diagramArrowBadge}>
          <ManeuverArrowIcon type={maneuver.type} size={28} color="#FFFFFF" />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {maneuver.exitNumber ? (
              <View style={s.exitBadge}>
                <Text style={s.exitBadgeText}>出口 {maneuver.exitNumber}</Text>
              </View>
            ) : null}
            <Text style={s.diagramDistText}>{formatDistanceMetersZh(distanceMeters)}</Text>
            <Text style={s.diagramActionLabel}>{model.hintText}</Text>
            <View style={s.schematicBadge}>
              <Text style={s.schematicBadgeText}>示意</Text>
            </View>
          </View>
          {roadLabel ? (
            <Text style={s.diagramDestText} numberOfLines={1}>
              往 {roadLabel}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={s.roadSurface}>
        {model.lanes.length >= 2 ? (
          <View style={s.diagramLaneRow}>
            {model.lanes.map((lane, idx) => {
              const recommended = model.recommendedIndexes.includes(idx);
              return (
                <View key={idx} style={s.diagramLaneSlot}>
                  {recommended ? <View style={s.routeBand} /> : null}
                  {idx > 0 ? (
                    <View style={s.laneDividerColumn}>
                      {[0, 1, 2, 3].map((seg) => (
                        <View key={seg} style={s.laneDividerDash} />
                      ))}
                    </View>
                  ) : null}
                  <View style={s.diagramLaneArrowTop}>
                    <LaneDirectionArrow
                      directions={lane.directions}
                      fallbackType={maneuver.type}
                      recommended={recommended}
                      size={26}
                    />
                  </View>
                  {recommended ? (
                    <View style={s.diagramLaneCarMark}>
                      <Ionicons name="navigate" size={16} color="#FFFFFF" />
                    </View>
                  ) : null}
                  <Text style={[s.diagramLaneLabel, recommended && s.diagramLaneLabelActive]}>
                    {recommended ? '建議車道' : ''}
                  </Text>
                </View>
              );
            })}
          </View>
        ) : (
          <View style={s.forkRow}>
            <View style={[s.forkBranch, sideLeft && s.forkBranchActive]}>
              <ManeuverArrowIcon
                type={sideLeft ? maneuver.type : 8}
                size={26}
                color={sideLeft ? RECOMMENDED_COLOR : DIM_COLOR}
              />
              <Text style={[s.forkText, sideLeft && s.forkTextActive]}>
                {sideLeft ? '依此方向行駛' : '主線方向'}
              </Text>
            </View>
            <View style={s.forkDivider} />
            <View style={[s.forkBranch, !sideLeft && s.forkBranchActive]}>
              <ManeuverArrowIcon
                type={!sideLeft ? maneuver.type : 8}
                size={26}
                color={!sideLeft ? RECOMMENDED_COLOR : DIM_COLOR}
              />
              <Text style={[s.forkText, !sideLeft && s.forkTextActive]}>
                {!sideLeft ? '依此方向行駛' : '主線方向'}
              </Text>
            </View>
          </View>
        )}
      </View>

      <Text style={s.sourceLabel}>{laneSourceLabelZh(model.source)}</Text>
    </View>
  );
};

const s = StyleSheet.create({
  hintPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.45)',
  },
  hintPillLight: {
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderColor: 'rgba(5, 150, 105, 0.35)',
  },
  hintText: { fontSize: 13, fontWeight: '800', color: '#F8FAFC' },
  hintSource: { fontSize: 10, fontWeight: '600', color: 'rgba(255,255,255,0.45)' },
  barCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.92)',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.14)',
    paddingHorizontal: 10,
    paddingVertical: 8,
    shadowColor: '#000',
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 6,
  },
  barCardLight: {
    backgroundColor: 'rgba(255,255,255,0.95)',
    borderColor: 'rgba(15,23,42,0.10)',
    shadowOpacity: 0.12,
  },
  barLaneRow: { flexDirection: 'row', alignItems: 'stretch' },
  barLaneSlot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 5,
    borderRadius: 8,
  },
  barLaneSlotActive: { backgroundColor: 'rgba(232, 106, 23, 0.28)' },
  barLaneDivider: {
    borderRightWidth: 1,
    borderRightColor: 'rgba(255,255,255,0.16)',
  },
  barHintText: {
    marginTop: 4,
    textAlign: 'center',
    fontSize: 12,
    fontWeight: '700',
    color: '#E2E8F0',
  },
  diagramCard: {
    marginTop: 8,
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: '#1E293B',
    borderWidth: 1.5,
    borderColor: 'rgba(52, 211, 153, 0.55)',
    shadowColor: '#000',
    shadowOpacity: 0.28,
    shadowRadius: 10,
    elevation: 8,
  },
  diagramHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 9,
    gap: 10,
  },
  diagramHeaderHighway: { backgroundColor: '#065F46' },
  diagramHeaderUrban: { backgroundColor: '#1D4ED8' },
  diagramArrowBadge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.16)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  exitBadge: {
    backgroundColor: '#FACC15',
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: 5,
  },
  exitBadgeText: { fontSize: 11, fontWeight: '900', color: '#1E293B' },
  schematicBadge: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.6)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 5,
  },
  schematicBadgeText: { fontSize: 10, fontWeight: '800', color: '#FFFFFF' },
  diagramDistText: { fontSize: 16, fontWeight: '900', color: '#FFFFFF' },
  diagramActionLabel: { fontSize: 12, fontWeight: '700', color: 'rgba(255,255,255,0.9)' },
  diagramDestText: { fontSize: 13, fontWeight: '700', color: '#ECFDF5', marginTop: 2 },
  roadSurface: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 10,
    paddingTop: 10,
    paddingBottom: 4,
  },
  diagramLaneRow: { flexDirection: 'row', alignItems: 'stretch' },
  diagramLaneSlot: {
    flex: 1,
    alignItems: 'center',
    minHeight: 92,
    paddingTop: 4,
  },
  routeBand: {
    position: 'absolute',
    top: 0,
    bottom: 18,
    left: '18%',
    right: '18%',
    borderRadius: 10,
    backgroundColor: 'rgba(232, 106, 23, 0.35)',
    borderWidth: 1,
    borderColor: 'rgba(52, 211, 153, 0.65)',
  },
  laneDividerColumn: {
    position: 'absolute',
    left: -1,
    top: 2,
    bottom: 20,
    width: 2,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  laneDividerDash: {
    width: 2,
    height: 12,
    borderRadius: 1,
    backgroundColor: 'rgba(255,255,255,0.45)',
  },
  diagramLaneArrowTop: { height: 32, alignItems: 'center', justifyContent: 'center' },
  diagramLaneCarMark: {
    marginTop: 14,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: '#E86A17',
    alignItems: 'center',
    justifyContent: 'center',
  },
  diagramLaneLabel: {
    marginTop: 'auto',
    fontSize: 10,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.5)',
    minHeight: 14,
  },
  diagramLaneLabelActive: { color: RECOMMENDED_COLOR, fontWeight: '800' },
  forkRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 6 },
  forkBranch: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 8,
  },
  forkBranchActive: { backgroundColor: 'rgba(232, 106, 23, 0.28)' },
  forkDivider: {
    width: 1,
    height: 30,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginHorizontal: 6,
  },
  forkText: { fontSize: 12, color: 'rgba(255,255,255,0.55)', fontWeight: '600' },
  forkTextActive: { color: RECOMMENDED_COLOR, fontWeight: '800' },
  sourceLabel: {
    backgroundColor: '#0F172A',
    paddingHorizontal: 12,
    paddingBottom: 8,
    fontSize: 10,
    fontWeight: '600',
    color: 'rgba(255,255,255,0.45)',
  },
});
