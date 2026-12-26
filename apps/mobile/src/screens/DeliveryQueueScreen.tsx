import React, { useState } from 'react';
import {
  FlatList,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import {
  CheckCircle2,
  Circle,
  Map as MapIcon,
  RefreshCw,
  SkipForward,
  XCircle,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import OsmRouteMap, { type OsmStopPin } from '../components/OsmRouteMap';
import { useApp } from '../context/AppContext';
import { COLORS } from '../theme';

export default function DeliveryQueueScreen() {
  const nav = useNavigation<{ navigate: (name: string) => void }>();
  const { activeRoute, recordStopStatus, finishRound, saveActiveRoute, pendingSync, syncNow, token } = useApp();
  const [syncMessage, setSyncMessage] = useState<{
    ok: boolean;
    text: string;
    /** Signing in or out makes an earlier message out of date. */
    token: string | null;
  } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const [showMap, setShowMap] = useState(true);
  const [nextVisitDraft, setNextVisitDraft] = useState<Record<string, string>>({});

  const stops = activeRoute.stops;
  const doneCount = stops.filter(
    (s) => s.deliveryStatus === 'DELIVERED' || s.deliveryStatus === 'SKIPPED' || s.deliveryStatus === 'FAILED',
  ).length;
  const currentStop =
    stops.find(
      (s) =>
        s.deliveryStatus !== 'DELIVERED' &&
        s.deliveryStatus !== 'SKIPPED' &&
        s.deliveryStatus !== 'FAILED',
    ) ?? null;

  const pins: OsmStopPin[] = stops.map((s) => ({
    id: s.id,
    sequence: s.sequence,
    name: s.name,
    latitude: s.latitude,
    longitude: s.longitude,
    state:
      s.id === currentStop?.id
        ? 'current'
        : s.deliveryStatus === 'DELIVERED'
          ? 'completed'
          : s.deliveryStatus === 'FAILED'
            ? 'failed'
            : 'remaining',
  }));

  async function handleSync() {
    const res = await syncNow();
    setSyncMessage({ ok: res.ok, text: res.message, token });
  }

  const needsSaving = pendingSync.some((e) => e.blocked && e.routeId === activeRoute.id);

  async function handleSaveRoute() {
    setSaving(true);
    const res = await saveActiveRoute();
    setSyncMessage({ ok: res.ok, text: res.message, token });
    setSaving(false);
  }

  function handleFinish() {
    if (doneCount < stops.length && !confirmFinish) {
      setConfirmFinish(true);
      return;
    }
    setConfirmFinish(false);
    finishRound();
    setSyncMessage({ ok: true, text: 'Round finished. The list is ready for your next one.', token });
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <View style={styles.headerRow}>
          <View style={styles.flex}>
            <Text style={styles.title}>{activeRoute.name}</Text>
            <Text style={styles.subtitle}>
              {doneCount} of {stops.length} stops done
            </Text>
          </View>

          <TouchableOpacity
            style={styles.mapToggleBtn}
            onPress={() => setShowMap((v) => !v)}
            activeOpacity={0.85}
          >
            <MapIcon color={COLORS.ink} size={14} />
            <Text style={styles.mapToggleText}>{showMap ? 'Hide map' : 'OSM Map'}</Text>
          </TouchableOpacity>

          <TouchableOpacity style={styles.syncBtn} onPress={handleSync} activeOpacity={0.85}>
            <RefreshCw color={COLORS.accentInk} size={14} />
            <Text style={styles.syncBtnText}>
              {token
                ? pendingSync.length > 0
                  ? `Sync (${pendingSync.length})`
                  : 'Sync'
                : 'Login & Sync'}
            </Text>
          </TouchableOpacity>
        </View>

        {needsSaving ? (
          <View style={styles.saveBox}>
            <Text style={styles.finishNote}>
              This route is not saved to your account yet, so its deliveries cannot sync.
            </Text>
            <TouchableOpacity
              style={[styles.finishBtn, styles.finishBtnReady]}
              onPress={handleSaveRoute}
              disabled={saving}
              activeOpacity={0.85}
            >
              <Text style={[styles.finishText, styles.finishTextReady]}>
                {saving ? 'Saving…' : 'Save route and sync'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {syncMessage && syncMessage.token === token ? (
          <Text style={[styles.syncMsg, !syncMessage.ok && styles.syncMsgBad]}>
            {syncMessage.text}
          </Text>
        ) : null}
      </View>

      {showMap ? (
        <View style={styles.mapPanel}>
          <OsmRouteMap
            stops={pins}
            routeGeometry={activeRoute.routeGeometry ?? null}
            startPoint={activeRoute.startPoint ?? null}
            endPoint={activeRoute.endPoint ?? null}
            height={190}
          />
          <TouchableOpacity
            style={styles.fullMapLink}
            onPress={() => nav.navigate('Map')}
            activeOpacity={0.85}
          >
            <Text style={styles.fullMapLinkText}>Open full-screen OSM + OSRM navigation view →</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      <FlatList
        data={stops}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        ListFooterComponent={
          doneCount > 0 ? (
            <View style={styles.finishBox}>
              {confirmFinish ? (
                <Text style={styles.finishNote}>
                  {stops.length - doneCount} stop{stops.length - doneCount === 1 ? ' has' : 's have'} no
                  outcome yet. Finish anyway?
                </Text>
              ) : null}
              <TouchableOpacity
                style={[styles.finishBtn, doneCount === stops.length && styles.finishBtnReady]}
                onPress={handleFinish}
                activeOpacity={0.85}
              >
                <Text
                  style={[
                    styles.finishText,
                    doneCount === stops.length && styles.finishTextReady,
                  ]}
                >
                  {confirmFinish ? 'Yes, finish round' : 'Finish round'}
                </Text>
              </TouchableOpacity>
              {confirmFinish ? (
                <TouchableOpacity
                  style={styles.finishBtn}
                  onPress={() => setConfirmFinish(false)}
                  activeOpacity={0.85}
                >
                  <Text style={styles.finishText}>Keep delivering</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          ) : null
        }
        renderItem={({ item }) => {
          const isDelivered = item.deliveryStatus === 'DELIVERED';
          const isSkipped = item.deliveryStatus === 'SKIPPED';
          const isFailed = item.deliveryStatus === 'FAILED';
          const isDone = isDelivered || isSkipped || isFailed;
          return (
            <View style={[styles.card, isDelivered && styles.cardDone]}>
              <View style={styles.cardHeader}>
                {isDelivered ? (
                  <CheckCircle2 color={COLORS.ok} size={22} />
                ) : isFailed ? (
                  <XCircle color={COLORS.bad} size={22} />
                ) : isSkipped ? (
                  <SkipForward color={COLORS.warn} size={22} />
                ) : (
                  <Circle color={COLORS.inkFaint} size={22} />
                )}
                <View style={styles.cardInfo}>
                  <Text style={styles.stopName}>
                    #{item.sequence} · {item.name}
                  </Text>
                  <Text style={styles.address}>{item.address}</Text>
                  <Text style={styles.items}>
                    {item.totalItems} item{item.totalItems === 1 ? '' : 's'}
                    {item.entranceInstructions ? ` · ${item.entranceInstructions}` : ''}
                  </Text>
                  {item.nextVisitNote ? (
                    <Text style={styles.nextNote}>Next visit: {item.nextVisitNote}</Text>
                  ) : null}
                </View>

                <TouchableOpacity
                  style={styles.navIconBtn}
                  onPress={() => nav.navigate('Map')}
                >
                  <MapIcon color={COLORS.info} size={16} />
                </TouchableOpacity>
              </View>

              {!isDone ? (
                <TextInput
                  style={styles.noteInput}
                  placeholder="Optional note for next visit…"
                  placeholderTextColor={COLORS.inkFaint}
                  value={nextVisitDraft[item.id] ?? ''}
                  onChangeText={(txt) => setNextVisitDraft((p) => ({ ...p, [item.id]: txt }))}
                />
              ) : null}

              <View style={styles.actions}>
                {!isDone ? (
                  <>
                    <TouchableOpacity
                      style={styles.deliverBtn}
                      onPress={() =>
                        recordStopStatus(item.id, 'DELIVERED', {
                          nextVisitNote: nextVisitDraft[item.id]?.trim() || undefined,
                        })
                      }
                      activeOpacity={0.85}
                    >
                      <Text style={styles.deliverBtnText}>Delivered</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.skipBtn}
                      onPress={() =>
                        recordStopStatus(item.id, 'SKIPPED', { reason: 'Skipped on beat' })
                      }
                      activeOpacity={0.85}
                    >
                      <Text style={styles.skipBtnText}>Skip</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.failBtn}
                      onPress={() =>
                        recordStopStatus(item.id, 'FAILED', { reason: 'Could not deliver' })
                      }
                      activeOpacity={0.85}
                    >
                      <Text style={styles.failBtnText}>Fail</Text>
                    </TouchableOpacity>
                  </>
                ) : (
                  <TouchableOpacity
                    style={styles.undoBtn}
                    onPress={() => recordStopStatus(item.id, 'PENDING')}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.undoBtnText}>Undo ({item.deliveryStatus})</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          );
        }}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: COLORS.bg },
  flex: { flex: 1 },
  header: {
    padding: 16,
    backgroundColor: COLORS.panel,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.border,
  },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { fontSize: 18, fontWeight: '800', color: COLORS.ink },
  subtitle: { fontSize: 12, color: COLORS.inkDim, marginTop: 2 },
  mapToggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: COLORS.surface2,
    borderWidth: 1,
    borderColor: COLORS.borderBright,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 9,
  },
  mapToggleText: { fontSize: 12, fontWeight: '600', color: COLORS.ink },
  mapPanel: {
    paddingHorizontal: 14,
    paddingTop: 12,
    paddingBottom: 6,
    backgroundColor: COLORS.bg,
  },
  fullMapLink: { paddingVertical: 6, alignItems: 'flex-end' },
  fullMapLinkText: { fontSize: 12, fontWeight: '600', color: COLORS.accent },
  syncBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: COLORS.accent,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 9,
  },
  syncBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.accentInk },
  syncMsg: { fontSize: 12, color: COLORS.ok, marginTop: 8 },
  syncMsgBad: { color: COLORS.warn },
  saveBox: { gap: 8, marginTop: 10 },
  finishBox: { gap: 8, marginTop: 4 },
  finishNote: { fontSize: 13, color: COLORS.warn, textAlign: 'center' },
  finishBtn: {
    minHeight: 48,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: COLORS.borderBright,
    backgroundColor: COLORS.surface2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  finishBtnReady: { backgroundColor: COLORS.accent, borderColor: COLORS.accent },
  finishText: { fontSize: 14, fontWeight: '700', color: COLORS.ink },
  finishTextReady: { color: COLORS.accentInk },
  list: { padding: 14, paddingBottom: 30, gap: 12 },
  card: {
    backgroundColor: COLORS.panel,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: COLORS.border,
    padding: 14,
  },
  cardDone: { borderColor: 'rgba(16, 185, 129, 0.35)' },
  cardHeader: { flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  cardInfo: { flex: 1 },
  stopName: { fontSize: 15, fontWeight: '700', color: COLORS.ink },
  address: { fontSize: 12, color: COLORS.inkDim, marginTop: 2 },
  items: { fontSize: 12, color: COLORS.accent, marginTop: 4 },
  nextNote: { fontSize: 11, color: COLORS.info, marginTop: 4 },
  navIconBtn: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: COLORS.infoSoft,
  },
  noteInput: {
    backgroundColor: COLORS.surface2,
    borderWidth: 1,
    borderColor: COLORS.border,
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 7,
    fontSize: 12,
    color: COLORS.ink,
    marginTop: 10,
  },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  deliverBtn: {
    flex: 1,
    minHeight: 48,
    backgroundColor: COLORS.ok,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deliverBtnText: { fontSize: 13, fontWeight: '700', color: COLORS.accentInk },
  skipBtn: {
    backgroundColor: COLORS.surface2,
    borderWidth: 1,
    borderColor: COLORS.borderBright,
    borderRadius: 9,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  skipBtnText: { fontSize: 12, fontWeight: '600', color: COLORS.inkDim },
  failBtn: {
    backgroundColor: COLORS.badSoft,
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.35)',
    borderRadius: 9,
    paddingHorizontal: 14,
    justifyContent: 'center',
  },
  failBtnText: { fontSize: 12, fontWeight: '700', color: COLORS.bad },
  undoBtn: {
    flex: 1,
    backgroundColor: COLORS.surface2,
    borderWidth: 1,
    borderColor: COLORS.borderBright,
    borderRadius: 9,
    paddingVertical: 9,
    alignItems: 'center',
  },
  undoBtnText: { fontSize: 12, fontWeight: '600', color: COLORS.inkDim },
});
