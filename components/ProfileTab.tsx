import React from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Platform,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as AppleAuthentication from 'expo-apple-authentication';
import { BlurView } from 'expo-blur';
import { Ionicons } from '@expo/vector-icons';
import { styles } from '../styles/theme';
import { RegionInfo, UserProfile, UserTaskItem } from '../services/api';

interface ProfileTabProps {
  appVersion: string;
  user: UserProfile | null;
  displayName: string;
  userTasksCount: number;
  userTasks?: UserTaskItem[];
  onToggleTask?: (taskId: string) => void;
  onDeleteTask?: (taskId: string) => void;
  userFavorites: any[];
  isLoadingAuth: boolean;
  region: RegionInfo;
  cloudSyncStatus: string;
  isSyncingCloud: boolean;
  onGoogleLogin: () => void;
  onAppleLogin: () => void;
  onLogout: () => void;
  onDeleteAccount: () => void;
  onOpenAccountSettings: () => void;
  onOpenRegionModal: () => void;
  onManualCloudSync: () => void;
}

export function ProfileTab({
  appVersion,
  user,
  displayName,
  userTasksCount,
  userTasks = [],
  onToggleTask,
  onDeleteTask,
  userFavorites,
  isLoadingAuth,
  region,
  cloudSyncStatus,
  isSyncingCloud,
  onGoogleLogin,
  onAppleLogin,
  onLogout,
  onDeleteAccount,
  onOpenAccountSettings,
  onOpenRegionModal,
  onManualCloudSync,
}: ProfileTabProps) {
  return (
    <View style={styles.sectionStack}>
      {user ? (
        <>
          <BlurView intensity={72} tint="light" style={styles.glassCard}>
            <View style={styles.profileTopRow}>
              <Image
                source={
                  user.picture || user.avatar
                    ? { uri: user.picture || user.avatar }
                    : require('../assets/icon.png')
                }
                style={styles.profileAvatar}
              />
              <View style={{ flex: 1, marginLeft: 14 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text style={[styles.profileName, { flexShrink: 1 }]} numberOfLines={1}>{displayName}</Text>
                  <View style={user.role === 'admin' || user.is_admin ? styles.adminBadge : styles.vipBadge}>
                    <Text style={user.role === 'admin' || user.is_admin ? styles.adminBadgeText : styles.vipBadgeText}>
                      {user.role === 'admin' || user.is_admin ? '管理員' : (user.role || 'user').toUpperCase()}
                    </Text>
                  </View>
                </View>
                <Text style={styles.profileEmail}>{user.email}</Text>
              </View>
            </View>

            <View style={styles.quotaRow}>
              <View style={styles.quotaCol}>
                <Text style={styles.quotaVal}>{user.task_quota ?? 2}</Text>
                <Text style={styles.quotaLbl}>監控配額</Text>
              </View>
              <View style={styles.oilColDivider} />
              <View style={styles.quotaCol}>
                <Text style={[styles.quotaVal, { color: '#059669' }]}>{userTasksCount}</Text>
                <Text style={styles.quotaLbl}>進行中任務</Text>
              </View>
              <View style={styles.oilColDivider} />
              <View style={styles.quotaCol}>
                <Text style={[styles.quotaVal, { color: '#DB2777' }]}>{userFavorites.length}</Text>
                <Text style={styles.quotaLbl}>收藏車牌</Text>
              </View>
            </View>

            <TouchableOpacity style={styles.logoutBtn} onPress={onLogout}>
              <Text style={styles.logoutBtnText}>登出此帳號</Text>
            </TouchableOpacity>
          </BlurView>

          {userTasks.length > 0 && (
            <BlurView intensity={65} tint="light" style={styles.glassCard}>
              <Text style={styles.oilCardTitle}>📋 我的監控任務 ({userTasks.length})</Text>
              <View style={{ gap: 8, marginTop: 10 }}>
                {userTasks.map((t: any, idx: number) => {
                  const tid = String(t.id || idx);
                  const enabled = t.enabled !== false;
                  return (
                    <View
                      key={tid}
                      style={{
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        paddingVertical: 8,
                        borderBottomWidth: idx < userTasks.length - 1 ? 1 : 0,
                        borderBottomColor: 'rgba(15,23,42,0.06)',
                        gap: 8,
                      }}
                    >
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 13, fontWeight: '800', color: '#1F2937' }} numberOfLines={1}>
                          {t.task_type === 'exam' ? '🏍️ ' : '🚙 '}
                          {t.name || t.target_number || '監控任務'}
                        </Text>
                        <Text style={{ fontSize: 11, color: '#6B7280' }} numberOfLines={1}>
                          {t.car_type || '不限車種'} · {t.station || '全台'} · {enabled ? '運行中' : '已暫停'}
                        </Text>
                      </View>
                      {onToggleTask && t.id && (
                        <TouchableOpacity
                          onPress={() => onToggleTask(String(t.id))}
                          style={{
                            paddingHorizontal: 10,
                            paddingVertical: 4,
                            borderRadius: 12,
                            backgroundColor: enabled ? '#DCFCE7' : '#F1F5F9',
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: '700', color: enabled ? '#15803D' : '#64748B' }}>
                            {enabled ? '暫停' : '啟用'}
                          </Text>
                        </TouchableOpacity>
                      )}
                      {onDeleteTask && t.id && (
                        <TouchableOpacity onPress={() => onDeleteTask(String(t.id))} hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}>
                          <Ionicons name="trash-outline" size={16} color="#DC2626" />
                        </TouchableOpacity>
                      )}
                    </View>
                  );
                })}
              </View>
            </BlurView>
          )}

          {userFavorites.length > 0 && (
            <BlurView intensity={65} tint="light" style={styles.glassCard}>
              <Text style={styles.oilCardTitle}>❤️ 我的收藏車牌 ({userFavorites.length})</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                {userFavorites.slice(0, 12).map((fav: any, i: number) => (
                  <View key={i} style={styles.pinkPlateBadge}>
                    <Text style={styles.pinkPlateText}>
                      {fav.plate_number || fav.plate || String(fav)}
                    </Text>
                  </View>
                ))}
              </View>
            </BlurView>
          )}
        </>
      ) : (
        <BlurView intensity={72} tint="light" style={styles.loginGlassCard}>
          <Image source={require('../assets/icon.png')} style={styles.loginLogo} />
          <Text style={styles.loginTitle}>登入 鍋巴 GOBA</Text>
          <Text style={styles.loginSubtitle}>
            登入 Google 帳號即可開啟車庫雲端備份，並同步您的收藏車牌、監控任務與個人化設定。
          </Text>

          <TouchableOpacity style={styles.googleBtn} onPress={onGoogleLogin} disabled={isLoadingAuth}>
            {isLoadingAuth ? (
              <ActivityIndicator color="#1F2937" />
            ) : (
              <>
                <Ionicons name="logo-google" size={18} color="#EA4335" style={{ marginRight: 10 }} />
                <Text style={styles.googleBtnText}>以 Google 帳號一鍵登入</Text>
              </>
            )}
          </TouchableOpacity>

          {Platform.OS === 'ios' && (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.SIGN_IN}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={14}
              style={{ width: '100%', height: 48, marginTop: 10 }}
              onPress={onAppleLogin}
            />
          )}
        </BlurView>
      )}

      <BlurView intensity={65} tint="light" style={styles.glassCard}>
        <Text style={styles.oilCardTitle}>帳戶與系統設定</Text>

        <TouchableOpacity style={styles.settingItem} onPress={onOpenAccountSettings}>
          <View style={styles.settingLeft}>
            <Ionicons name="person-circle-outline" size={20} color="#DB2777" />
            <Text style={styles.settingText}>帳戶資訊設定</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, maxWidth: '50%' }}>
            <Text style={{ fontSize: 12, color: '#9CA3AF', flexShrink: 1 }} numberOfLines={1}>{displayName}</Text>
            <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
          </View>
        </TouchableOpacity>

        <View style={styles.softDivider} />

        <TouchableOpacity style={styles.settingItem} onPress={onOpenRegionModal}>
          <View style={styles.settingLeft}>
            <Ionicons name="location-outline" size={20} color="#2563EB" />
            <Text style={styles.settingText}>地區與定位設定</Text>
          </View>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, flexShrink: 1, maxWidth: '50%' }}>
            <Text style={{ fontSize: 12, color: '#9CA3AF', flexShrink: 1 }} numberOfLines={1}>{region.name}</Text>
            <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
          </View>
        </TouchableOpacity>

        {user && (
          <>
            <View style={styles.softDivider} />
            <TouchableOpacity
              style={styles.settingItem}
              onPress={onManualCloudSync}
              disabled={isSyncingCloud}
            >
              <View style={styles.settingLeft}>
                <Ionicons name="cloud-done-outline" size={20} color="#0EA5E9" />
                <Text style={styles.settingText}>車庫雲端同步</Text>
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                {isSyncingCloud ? (
                  <ActivityIndicator size="small" color="#0EA5E9" />
                ) : (
                  <Text style={{ fontSize: 11, color: '#059669', fontWeight: '700' }}>
                    {cloudSyncStatus || '立即同步'}
                  </Text>
                )}
              </View>
            </TouchableOpacity>
          </>
        )}

        <View style={styles.softDivider} />

        <TouchableOpacity style={styles.settingItem} onPress={() => Linking.openURL('https://plate.mmlovenn.com').catch(() => {})}>
          <View style={styles.settingLeft}>
            <Ionicons name="globe-outline" size={20} color="#059669" />
            <Text style={styles.settingText}>車牌尋找助手網頁版</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
        </TouchableOpacity>

        <View style={styles.softDivider} />

        <TouchableOpacity style={styles.settingItem} onPress={() => Linking.openURL('https://mmlovenn.com/privacy').catch(() => {})}>
          <View style={styles.settingLeft}>
            <Ionicons name="shield-checkmark-outline" size={20} color="#2563EB" />
            <Text style={styles.settingText}>隱私權政策</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
        </TouchableOpacity>

        {user && (
          <>
            <View style={styles.softDivider} />
            <TouchableOpacity style={styles.settingItem} onPress={onDeleteAccount}>
              <View style={styles.settingLeft}>
                <Ionicons name="trash-outline" size={20} color="#DC2626" />
                <Text style={[styles.settingText, { color: '#DC2626' }]}>刪除帳號與雲端資料</Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color="#DC2626" />
            </TouchableOpacity>
          </>
        )}

        <View style={styles.softDivider} />

        <TouchableOpacity
          style={styles.settingItem}
          onPress={() =>
            Alert.alert(
              '關於 鍋巴 GOBA',
              `鍋巴 GOBA v${appVersion}\n即時氣象：Open-Meteo\n官方油價：台灣中油\n即時路況：交通部高公局 1968\n即時停車：雙北停管處官方開放資料`
            )
          }
        >
          <View style={styles.settingLeft}>
            <Ionicons name="sparkles-outline" size={20} color="#8B5CF6" />
            <Text style={styles.settingText}>關於 鍋巴 GOBA</Text>
          </View>
          <Text style={{ fontSize: 12, color: '#9CA3AF' }}>v{appVersion}</Text>
        </TouchableOpacity>
      </BlurView>
    </View>
  );
}
