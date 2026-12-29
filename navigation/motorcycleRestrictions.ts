import { VehicleClassId } from './types';

/**
 * 台灣機車禁行路段資料（規則式判斷 + 著名路段清單）
 *
 * 覆蓋範圍（誠實說明）：
 * - 規則式：國道（高速公路）編號、省道快速公路編號、名稱含「快速道路／快速公路／高架道路」
 *   的市區快速（高架）道路，依車種判斷禁行與否。
 * - 清單式：公路局公告的大型重機禁行 6 段、蘇花改／南迴改長隧道、雪山隧道、八卦山隧道，
 *   以及台北／新北／高雄市區快速道路名稱。
 * - 未覆蓋：各縣市平面道路「禁行機車」內側車道、兩段式左轉路口、臨時施工／活動管制、
 *   地方政府個案公告路段。這些無法由道路編號或名稱可靠推斷，仍須以現場標誌為準。
 *
 * 使用方式：路線仍由後端 Valhalla 依 vehicle_type 規劃；本檔在前端對規劃結果的
 * maneuver 路名做稽核（audit），若行經疑似禁行路段，產生警告文字提醒騎士確認，
 * 不會自行改道。白牌（scooter）另外會在 valhalla.ts 強制帶 avoid_highways。
 *
 * 資料查證日：2026-12-30。每筆清單資料皆註明來源（sourceIds 對應下方 SOURCES）。
 */

export const MOTORCYCLE_RESTRICTION_DATA_AS_OF = '2026-12-30';

export interface RestrictionSource {
  id: string;
  label: string;
  url: string;
}

export const MOTORCYCLE_RESTRICTION_SOURCES: RestrictionSource[] = [
  {
    id: 'penalty-act-92',
    label: '道路交通管理處罰條例第92條（全國法規資料庫）：機車禁止行駛高速公路，550cc以上大型重機得依交通部公告路段及時段行駛；大型重機比照小型汽車',
    url: 'https://law.moj.gov.tw/LawClass/LawParaDeatil.aspx?pcode=K0040012&bp=6',
  },
  {
    id: 'freeway-rules-19',
    label: '高速公路及快速公路交通管制規則第19條、第2條之1（全國法規資料庫）：機車不得行駛高速公路及快速公路，大型重機不受快速公路限制（另有禁止公告者除外）',
    url: 'https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode=K0040019&flno=19',
  },
  {
    id: 'thb-expressway-table',
    label: '交通部公路局「大型重型機車開放及禁行路段」表：省道快速公路除6處末端銜接高速公路路段（含台76線八卦山隧道）外均開放大型重機；台63線中投公路一併開放',
    url: 'https://www.thb.gov.tw/News_ExpresswaySection.aspx?n=462&sms=13790&page=2&PageSize=10',
  },
  {
    id: 'hpb-national3a',
    label: '內政部警政署國道公路警察局問答：國道3號甲線屬快速公路範圍，大型重型機車（黃牌、紅牌）得行駛並可附載座人',
    url: 'https://www.hpb.npa.gov.tw/ch/app/faq/view?module=faq&id=2606&serno=A24717',
  },
  {
    id: 'thb-suhua',
    label: '交通部公路局東區養護工程分局蘇花改行車宣導：111年9月1日正式開放大型重型機車通行蘇花改；114年4月30日起中仁隧道試辦開放普通重型機車',
    url: 'https://thbu4.thb.gov.tw/cp.aspx?n=5025',
  },
  {
    id: 'thb-suhua-zhongren',
    label: '交通部公路局新聞稿：蘇花改中仁隧道自114年4月30日起試辦開放普通重型機車（逾50～250cc）通行；除仁水隧道外，普通重機仍屬蘇花改非允車種',
    url: 'https://www.thb.gov.tw/News_Content_Table.aspx?n=7839&sms=13275&s=270380',
  },
  {
    id: 'thb-nanhui',
    label: '交通部公路局新聞稿：草埔森永隧道（南迴改安朔～草埔段）110年4月30日12時起正式開放大型重型機車通行；普通重型機車禁止行駛該路段',
    url: 'https://www.thb.gov.tw/News_Content.aspx?n=87&s=62350',
  },
  {
    id: 'taipei-expressways',
    label: '臺北市政府交通局：堤頂大道、環東大道、水源、環河南北、信義、洲美快速道路及建國、市民、基隆、新生高架等10條快速（高架）道路開放大型重型機車（銜接高速公路末端除外）',
    url: 'https://english.udd.gov.taipei/News_Content.aspx?n=DD9CEC17A97FBC64&s=5C55CA70EB23A7E8&sms=72544237BBE4C5F6',
  },
  {
    id: 'ndc-city-expressway-reply',
    label: '國家發展委員會法規鬆綁建言回復（交通部／新北市／高雄市）：白牌機車得否行駛市區快速道路由地方主管機關管制；新北環河快速道路部分路段設機車通行空間，高雄大中高架暫不開放250cc以下機車',
    url: 'https://www.ndc.gov.tw/Laws_Detail.aspx?type=1&n=8F975A25CF6E91F4&s=8D1A53195573140F',
  },
];

export type MotorcycleKind = 'scooter' | 'heavy';

export function motorcycleKindOf(vehicle: VehicleClassId): MotorcycleKind | null {
  if (vehicle === 'scooter') return 'scooter';
  if (vehicle === 'heavy_moto' || vehicle === 'heavy_moto_red' || vehicle === 'heavy_moto_yellow') {
    return 'heavy';
  }
  return null;
}

/** 國道（高速公路）主線編號：全部禁行機車（含大型重機；550cc以上僅得依交通部公告路段行駛，目前無公告開放路段）。 */
export const FREEWAY_REFS = ['1', '2', '3', '4', '5', '6', '8', '10'] as const;

/**
 * 省道快速公路編號：普通機車（白牌）禁行；大型重機原則開放，
 * 僅清單中 6 段末端銜接國道路段禁行（見 NAMED_RESTRICTIONS）。
 * 台63線（中投公路）非快速公路，但公路局一併開放大型重機，故列入供白牌警示參考。
 */
export const PROVINCIAL_EXPRESSWAY_REFS = [
  '61',
  '62',
  '64',
  '65',
  '66',
  '68',
  '72',
  '74',
  '76',
  '78',
  '82',
  '84',
  '86',
  '88',
] as const;

export interface NamedRestriction {
  id: string;
  /** 路段顯示名稱 */
  label: string;
  /** 禁行車種 */
  bannedFor: MotorcycleKind[];
  /**
   * 路名比對關鍵字（出現在 maneuver 的 streetNames／instruction／signToward 即命中）。
   * 若同時設定 segmentKeywords，須路名與路段關鍵字同時出現才視為確定命中；
   * 只出現路名時降為「請確認」等級（因為同一條快速公路只有末端一段禁行）。
   */
  matchNames: string[];
  segmentKeywords?: string[];
  /** 例外／替代道路說明 */
  note: string;
  sourceIds: string[];
}

/**
 * 著名禁行路段清單。僅收錄有官方來源查證者，不推測未公告路段。
 */
export const NAMED_RESTRICTIONS: NamedRestriction[] = [
  // ---- 大型重機禁行的省道快速公路末端 6 段（公路局官方表）----
  {
    id: 'tw65-tucheng-end',
    label: '台65線土城一交流道～土城交流道（10k+980～12k+320）',
    bannedFor: ['heavy'],
    matchNames: ['台65線', '台65'],
    segmentKeywords: ['土城一', '土城交流道', '土城系統'],
    note: '大型重機僅得行駛五股端～土城一交流道，往南銜接國道3號路段禁行，請於土城一交流道駛離。',
    sourceIds: ['thb-expressway-table'],
  },
  {
    id: 'tw74-wufeng-end',
    label: '台74線草湖交流道～霧峰交流道（34k+000～39k+235）',
    bannedFor: ['heavy'],
    matchNames: ['台74線', '台74'],
    segmentKeywords: ['草湖', '霧峰'],
    note: '大型重機僅得行駛快官～草湖交流道，草湖以南銜接國道3號霧峰交流道路段禁行。',
    sourceIds: ['thb-expressway-table'],
  },
  {
    id: 'tw76-baguashan-tunnel',
    label: '台76線林厝交流道～中興系統交流道（26k+500～32k+600，含八卦山隧道）',
    bannedFor: ['heavy', 'scooter'],
    matchNames: ['八卦山隧道'],
    note: '八卦山隧道禁行所有機車（含大型重機）；大型重機僅得行駛台76線埔鹽～林厝交流道。',
    sourceIds: ['thb-expressway-table', 'freeway-rules-19'],
  },
  {
    id: 'tw78-gukeng-end',
    label: '台78線古坑交流道～古坑系統交流道（39k+190～43k+520）',
    bannedFor: ['heavy'],
    matchNames: ['台78線', '台78'],
    segmentKeywords: ['古坑系統', '古坑交流道'],
    note: '大型重機僅得行駛台西～古坑交流道，往東銜接國道3號路段禁行。',
    sourceIds: ['thb-expressway-table'],
  },
  {
    id: 'tw82-jiayi-end',
    label: '台82線嘉義交流道～水上系統交流道（31k+980～34k+740）',
    bannedFor: ['heavy'],
    matchNames: ['台82線', '台82'],
    segmentKeywords: ['水上系統', '嘉義交流道'],
    note: '大型重機僅得行駛朴子～嘉義交流道，往東銜接國道1號路段禁行。',
    sourceIds: ['thb-expressway-table'],
  },
  {
    id: 'tw88-wujia-end',
    label: '台88線五甲系統交流道～鳳山交流道（0k+000～2k+400）',
    bannedFor: ['heavy'],
    matchNames: ['台88線', '台88'],
    segmentKeywords: ['五甲系統', '鳳山交流道'],
    note: '大型重機僅得行駛鳳山交流道～竹田端，往西銜接國道1號五甲系統路段禁行。',
    sourceIds: ['thb-expressway-table'],
  },
  // ---- 長隧道／改善路段 ----
  {
    id: 'xueshan-tunnel',
    label: '雪山隧道（國道5號）',
    bannedFor: ['heavy', 'scooter'],
    matchNames: ['雪山隧道'],
    note: '國道5號全線禁行機車（含大型重機），宜蘭往返台北請改走台2線濱海公路或台9線北宜公路。',
    sourceIds: ['penalty-act-92', 'freeway-rules-19'],
  },
  {
    id: 'suhua-improvement',
    label: '蘇花改（台9線蘇澳～東澳、南澳～和平段，含東澳／觀音／谷風隧道）',
    bannedFor: ['scooter'],
    matchNames: ['蘇花改', '東澳隧道', '觀音隧道', '谷風隧道'],
    note: '普通機車（白牌）禁行蘇花改，僅仁水隧道機慢車道可走、中仁隧道自2025-04-30起試辦開放（機車專用道速限50）；其餘路段請改走台9丁線舊蘇花。大型重機自2022-09-01起全線開放。',
    sourceIds: ['thb-suhua', 'thb-suhua-zhongren'],
  },
  {
    id: 'nanhui-caoPu-tunnel',
    label: '南迴改安朔～草埔段（草埔森永隧道）',
    bannedFor: ['scooter'],
    matchNames: ['草埔森永隧道', '草埔隧道', '南迴改'],
    note: '普通機車（白牌）禁行南迴改安朔～草埔段，請改走台9戊線舊南迴（壽卡）。大型重機自2021-04-30起正式開放。',
    sourceIds: ['thb-nanhui'],
  },
  // ---- 市區快速（高架）道路：白牌禁行、大型重機原則開放 ----
  {
    id: 'taipei-city-expressways',
    label: '台北市快速（高架）道路（市民高架、建國高架、環東大道、水源／環河南北／信義／洲美快速道路、基隆／新生高架、堤頂大道高架段）',
    bannedFor: ['scooter'],
    matchNames: [
      '市民高架',
      '市民大道高架',
      '建國高架',
      '環東大道',
      '水源快速道路',
      '環河南北快速道路',
      '環河北路高架',
      '環河南路高架',
      '信義快速道路',
      '洲美快速道路',
      '基隆高架',
      '基隆快速道路',
      '新生高架',
    ],
    note: '普通機車（白牌）禁行台北市快速（高架）道路，請走平面道路；大型重機原則開放，但建國高架北上民權東路出口以北、環東大道銜接南港聯絡道等接國道末端禁行，請提前駛離。',
    sourceIds: ['taipei-expressways', 'ndc-city-expressway-reply'],
  },
  {
    id: 'newtaipei-riverside-expressways',
    label: '新北環河快速道路／新店環河快速道路',
    bannedFor: ['scooter'],
    matchNames: ['新北環河快速道路', '新店環河快速道路', '環河快速道路'],
    note: '普通機車（白牌）原則禁行環河快速道路主線，但部分平面／機慢車專用路段開放機車通行，請依現場標誌確認所行駛的是主線或機車專用道。',
    sourceIds: ['ndc-city-expressway-reply'],
  },
  {
    id: 'kaohsiung-dazhong-elevated',
    label: '高雄大中路高架（大中高架道路）',
    bannedFor: ['scooter'],
    matchNames: ['大中路高架', '大中高架'],
    note: '高雄市政府暫不開放250cc以下機車行駛大中高架，普通機車請走大中地下道或平面道路。',
    sourceIds: ['ndc-city-expressway-reply'],
  },
];

/** 大型重機明確開放、稽核時不得誤報的路段（供文案與判斷說明）。 */
export const HEAVY_MOTO_ALLOWED_NOTES: { label: string; note: string; sourceIds: string[] }[] = [
  {
    label: '國道3號甲線（台北聯絡道）',
    note: '屬快速公路範圍，黃牌與紅牌大型重機全線可走（可雙載）；普通機車仍禁行。東端銜接國道3號主線禁行，切勿直行駛入。',
    sourceIds: ['hpb-national3a'],
  },
  {
    label: '省道快速公路（台61、62、62甲、64、65、66、68、68甲、72、74、76、78、82、84、86、88線）與台63線中投公路',
    note: '大型重機原則全線開放，僅台65、74、76、78、82、88線末端銜接國道共6段禁行（見清單）。',
    sourceIds: ['thb-expressway-table', 'freeway-rules-19'],
  },
  {
    label: '蘇花改全線、南迴改安朔～草埔段（草埔森永隧道）',
    note: '大型重機已正式開放（蘇花改2022-09-01、南迴改2021-04-30），長隧道內請開頭燈並保持安全距離。',
    sourceIds: ['thb-suhua', 'thb-nanhui'],
  },
];

export type RoadClass = 'freeway' | 'freeway_3a' | 'provincial_expressway' | 'city_expressway' | 'other';

export interface RoadClassification {
  roadClass: RoadClass;
  /** 顯示用編號，如「國道1號」「台64線」 */
  refLabel: string | null;
}

const FREEWAY_RE = /國道\s*(\d{1,2})\s*號?\s*(甲)?|國\s*(\d{1,2})\s*(甲)?\s*線/;
const PROVINCIAL_RE = /台\s*(\d{1,3})\s*(甲|乙|丙|丁|戊)?\s*線/;

/** 依路名（OSM／Valhalla maneuver 路名）做規則式道路等級判斷。 */
export function classifyRoadName(name: string): RoadClassification {
  const n = name.replace(/\s+/g, '');
  const fw = n.match(FREEWAY_RE);
  if (fw) {
    const num = fw[1] || fw[3];
    const isA = Boolean(fw[2] || fw[4]);
    if (num === '3' && isA) return { roadClass: 'freeway_3a', refLabel: '國道3號甲線' };
    return { roadClass: 'freeway', refLabel: `國道${num}號${isA ? '甲線' : ''}` };
  }
  if (/高速公路/.test(n) && !/快速/.test(n)) {
    return { roadClass: 'freeway', refLabel: name };
  }
  const pv = n.match(PROVINCIAL_RE);
  if (pv && (PROVINCIAL_EXPRESSWAY_REFS as readonly string[]).includes(pv[1]) && !pv[2]) {
    return { roadClass: 'provincial_expressway', refLabel: `台${pv[1]}線` };
  }
  if (/快速道路|快速公路|高架道路/.test(n)) {
    return { roadClass: 'city_expressway', refLabel: name };
  }
  return { roadClass: 'other', refLabel: null };
}

export interface RestrictionFinding {
  /** banned = 確定禁行；check = 可能行經禁行段，請確認 */
  severity: 'banned' | 'check';
  label: string;
  message: string;
  sourceIds: string[];
}

export interface AuditableManeuver {
  streetNames?: string[];
  instruction?: string;
  signToward?: string | null;
}

/**
 * 對規劃結果做禁行稽核：掃描每段 maneuver 的路名／指示／往向文字。
 * 回傳去重後的警告清單（banned 優先）。非機車車種回傳空陣列。
 */
export function auditRouteForMotorcycleRestrictions(
  vehicle: VehicleClassId,
  maneuvers: AuditableManeuver[]
): RestrictionFinding[] {
  const kind = motorcycleKindOf(vehicle);
  if (!kind || !Array.isArray(maneuvers)) return [];

  const findings = new Map<string, RestrictionFinding>();
  const add = (f: RestrictionFinding) => {
    const key = `${f.label}|${f.severity}`;
    if (!findings.has(key)) findings.set(key, f);
  };

  for (const m of maneuvers) {
    const names = Array.isArray(m.streetNames) ? m.streetNames : [];
    const blob = [...names, m.instruction || '', m.signToward || ''].join(' ');

    // 1) 清單式著名路段
    for (const r of NAMED_RESTRICTIONS) {
      if (!r.bannedFor.includes(kind)) continue;
      if (!r.matchNames.some((k) => blob.includes(k))) continue;
      if (r.segmentKeywords && r.segmentKeywords.length > 0) {
        const segmentHit = r.segmentKeywords.some((k) => blob.includes(k));
        add({
          severity: segmentHit ? 'banned' : 'check',
          label: r.label,
          message: segmentHit
            ? `路線行經「${r.label}」，此車種禁行。${r.note}`
            : `路線行經${r.matchNames[0]}，請確認未駛入禁行段「${r.label}」。${r.note}`,
          sourceIds: r.sourceIds,
        });
      } else {
        add({
          severity: 'banned',
          label: r.label,
          message: `路線行經「${r.label}」，此車種禁行。${r.note}`,
          sourceIds: r.sourceIds,
        });
      }
    }

    // 2) 規則式道路等級
    for (const name of names) {
      const c = classifyRoadName(name);
      if (c.roadClass === 'freeway') {
        add({
          severity: 'banned',
          label: c.refLabel || '國道（高速公路）',
          message: `路線行經「${c.refLabel || name}」，機車（含大型重機）禁行國道高速公路（550cc以上僅得依交通部公告路段行駛，目前無公告開放路段；國道3號甲線除外）。`,
          sourceIds: ['penalty-act-92', 'freeway-rules-19'],
        });
      } else if (c.roadClass === 'freeway_3a' && kind === 'scooter') {
        add({
          severity: 'banned',
          label: '國道3號甲線（台北聯絡道）',
          message: '路線行經「國道3號甲線」，普通機車（白牌）禁行，僅大型重機（黃／紅牌）可走。',
          sourceIds: ['hpb-national3a'],
        });
      } else if (c.roadClass === 'provincial_expressway' && kind === 'scooter') {
        add({
          severity: 'check',
          label: `${c.refLabel}（省道快速公路）`,
          message: `路線行經「${c.refLabel}」，普通機車（白牌）禁行省道快速公路主線；若實際行駛的是平面側車道，請依現場標誌確認。`,
          sourceIds: ['freeway-rules-19', 'thb-expressway-table'],
        });
      } else if (c.roadClass === 'city_expressway' && kind === 'scooter') {
        add({
          severity: 'check',
          label: name,
          message: `路線行經「${name}」，市區快速（高架）道路原則禁行普通機車（白牌），部分路段設有機車專用道，請依現場標誌確認。`,
          sourceIds: ['ndc-city-expressway-reply'],
        });
      }
    }
  }

  return [...findings.values()].sort((a, b) =>
    a.severity === b.severity ? 0 : a.severity === 'banned' ? -1 : 1
  );
}

/** 把稽核結果組成可直接顯示的警告文字；無命中回傳 null。 */
export function formatRestrictionWarning(findings: RestrictionFinding[]): string | null {
  if (!findings.length) return null;
  const lines = findings.slice(0, 3).map((f) => `${f.severity === 'banned' ? '⛔' : '⚠️'} ${f.message}`);
  if (findings.length > 3) lines.push(`…另有 ${findings.length - 3} 處疑似禁行路段，請逐段確認。`);
  lines.push('禁行資料查證日 ' + MOTORCYCLE_RESTRICTION_DATA_AS_OF + '，實際管制以現場標誌為準。');
  return lines.join('\n');
}

/** 車種禁行覆蓋範圍說明（供 vehicleRestrictions 的 verificationNote 使用）。 */
export function motorcycleCoverageNote(vehicle: VehicleClassId): string | null {
  const kind = motorcycleKindOf(vehicle);
  if (kind === 'scooter') {
    return `摩托車模式：規劃時避開國道與高速公路，並檢查省道快速公路、市區快速（高架）道路、蘇花改（仁水隧道可走、中仁隧道試辦中）與南迴改草埔森永隧道等禁行路段，行經疑似禁行段會在路線警告提示。平面道路禁行機車內側道、待轉路口與臨時管制無法逐段驗證，請以現場標誌為準（資料查證日 ${MOTORCYCLE_RESTRICTION_DATA_AS_OF}）。`;
  }
  if (kind === 'heavy') {
    return `重機模式（黃／紅牌路權相同）：避開國道高速公路（國道3號甲線屬快速公路範圍、黃紅牌皆可走），可走省道快速公路與市區高架，但台65／74／76／78／82／88線末端銜接國道共6段（含八卦山隧道）禁行，行經時會在路線警告提示；蘇花改、南迴改已開放大型重機。地方個案禁行與臨時管制無法逐段驗證，請以現場標誌為準（資料查證日 ${MOTORCYCLE_RESTRICTION_DATA_AS_OF}）。`;
  }
  return null;
}
