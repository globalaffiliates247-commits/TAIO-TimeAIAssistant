'use client';

import React, { useState } from 'react';
import { MapPin, Radio, Plus, Trash2, Navigation, AlertTriangle, Check } from 'lucide-react';
import type { PlaceRule, SavedPlace } from '@/types';
import { useT } from '@/i18n/useT';
import {
  MAX_GEOFENCE_REGIONS,
  MIN_GEOFENCE_RADIUS_METERS,
  getCurrentCoordinates,
} from '../geofenceService';

interface PlacesTabContentProps {
  savedPlaces: SavedPlace[];
  isCool: boolean;
  onSavePlace: (place: SavedPlace) => void;
  onDeletePlace: (placeId: string) => void;
  onToggleMonitoring: (placeId: string) => void;
  onShowToast: (msg: string, onUndo?: () => void, type?: 'confirmation' | 'error') => void;
}

export const PlacesTabContent: React.FC<PlacesTabContentProps> = ({
  savedPlaces,
  isCool,
  onSavePlace,
  onDeletePlace,
  onToggleMonitoring,
  onShowToast,
}) => {
  const { t } = useT();
  const [showAddForm, setShowAddForm] = useState(false);
  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [latStr, setLatStr] = useState('');
  const [lngStr, setLngStr] = useState('');
  const [radiusStr, setRadiusStr] = useState('150');
  const [isFetchingLoc, setIsFetchingLoc] = useState(false);

  const [rulePlaceId, setRulePlaceId] = useState<string | null>(null);
  const [ruleTrigger, setRuleTrigger] = useState<'arrive' | 'leave'>('arrive');
  const [ruleAction, setRuleAction] = useState<'remind_task' | 'auto_done' | 'time_segment'>('remind_task');
  const [ruleTaskTitle, setRuleTaskTitle] = useState('');

  const activeMonitoredCount = savedPlaces.filter(p => p.isMonitoring).length;

  const handleFetchCurrentLocation = async () => {
    setIsFetchingLoc(true);
    try {
      const coords = await getCurrentCoordinates();
      setLatStr(String(Number(coords.latitude.toFixed(6))));
      setLngStr(String(Number(coords.longitude.toFixed(6))));
    } catch {
      onShowToast(
        t('journal:geofence.locationFetchFailed', 'Không lấy được vị trí hiện tại. Bạn có thể nhập tay kinh độ/vĩ độ.'),
        undefined,
        'error'
      );
    } finally {
      setIsFetchingLoc(false);
    }
  };

  const handleCreatePlace = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) return;

    const lat = Number(latStr);
    const lng = Number(lngStr);
    if (!latStr.trim() || !lngStr.trim() || Number.isNaN(lat) || Number.isNaN(lng)) {
      onShowToast(
        t('journal:geofence.coordsMissing', 'Vui lòng nhập hoặc lấy toạ độ trước khi bật giám sát.'),
        undefined,
        'error'
      );
      return;
    }
    if (lat < -90 || lat > 90 || lng < -180 || lng > 180) {
      onShowToast(
        t('journal:geofence.invalidCoords', 'Toạ độ không hợp lệ (Vĩ độ: -90..90, Kinh độ: -180..180).'),
        undefined,
        'error'
      );
      return;
    }

    const radius = Math.max(MIN_GEOFENCE_RADIUS_METERS, Number(radiusStr) || 150);
    const newPlace: SavedPlace = {
      id: `place-${Date.now().toString(36)}`,
      name: trimmedName,
      address: address.trim() || undefined,
      latitude: lat,
      longitude: lng,
      radiusMeters: radius,
      isMonitoring: false,
      isCurrentLocation: false,
      rules: [],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    };

    onSavePlace(newPlace);
    setName('');
    setAddress('');
    setLatStr('');
    setLngStr('');
    setRadiusStr('150');
    setShowAddForm(false);
  };

  const handleAddRule = (place: SavedPlace) => {
    const trimmedTask = ruleTaskTitle.trim();
    if (!trimmedTask) return;
    const newRule: PlaceRule = {
      id: `rule-${Date.now().toString(36)}`,
      trigger: ruleTrigger,
      actionType: ruleAction,
      taskTitle: trimmedTask,
    };
    onSavePlace({
      ...place,
      rules: [...place.rules, newRule],
      updatedAt: Date.now(),
    });
    setRuleTaskTitle('');
    setRulePlaceId(null);
  };

  const handleRemoveRule = (place: SavedPlace, ruleId: string) => {
    onSavePlace({
      ...place,
      rules: place.rules.filter(r => r.id !== ruleId),
      updatedAt: Date.now(),
    });
  };

  return (
    <div className="space-y-4">
      {/* OS Limits & Privacy Banner */}
      <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-1.5">
        <div className="flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>{t('journal:geofence.osLimits', 'Giới hạn hệ điều hành (iOS): tối đa 20 vùng giám sát cùng lúc; bán kính tối thiểu 100m; iOS có thể phát hiện trễ vài phút để tiết kiệm pin.')}</span>
        </div>
        <div className="flex items-start gap-2 text-emerald-800">
          <MapPin className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
          <span>{t('journal:geofence.localPrivacy', 'Bảo mật tuyệt đối: Vị trí chỉ được xử lý cục bộ trên thiết bị (Local on-device).')}</span>
        </div>
        <div className="text-[11px] font-semibold text-amber-800">
          {activeMonitoredCount}/{MAX_GEOFENCE_REGIONS}
        </div>
      </div>

      {/* Add Place Button / Form */}
      {!showAddForm ? (
        <button
          type="button"
          onClick={() => setShowAddForm(true)}
          className="w-full py-2.5 px-3 rounded-xl border border-dashed border-slate-300 hover:border-slate-400 bg-slate-50 hover:bg-slate-100 text-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>{t('journal:geofence.addPlace', '+ Thêm địa điểm')}</span>
        </button>
      ) : (
        <form onSubmit={handleCreatePlace} className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {t('journal:geofence.placeName', 'Tên địa điểm')}
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('journal:geofence.placeNamePlaceholder', 'VD: Nhà riêng, Văn phòng, Phòng gym...')}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-amber-400"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              {t('journal:geofence.address', 'Địa chỉ / Ghi chú (tuỳ chọn)')}
            </label>
            <input
              type="text"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-amber-400"
            />
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={isFetchingLoc}
              onClick={handleFetchCurrentLocation}
              className="w-full py-2 px-3 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              <span>
                {isFetchingLoc
                  ? t('journal:geofence.fetchingLocation', 'Đang lấy toạ độ...')
                  : t('journal:geofence.getCurrentLocation', 'Lấy vị trí hiện tại')}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t('journal:geofence.latitude', 'Vĩ độ')}
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={latStr}
                  onChange={(e) => setLatStr(e.target.value)}
                  placeholder="10.7769"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-amber-400"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 mb-1">
                  {t('journal:geofence.longitude', 'Kinh độ')}
                </label>
                <input
                  type="number"
                  step="any"
                  required
                  value={lngStr}
                  onChange={(e) => setLngStr(e.target.value)}
                  placeholder="106.7009"
                  className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-amber-400"
                />
              </div>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-semibold text-slate-600 mb-1">
              {t('journal:geofence.radiusMeters', 'Bán kính (m, tối thiểu 100m)')}
            </label>
            <input
              type="number"
              min={MIN_GEOFENCE_RADIUS_METERS}
              step={50}
              value={radiusStr}
              onChange={(e) => setRadiusStr(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded-xl border border-slate-200 bg-white text-slate-800 outline-none focus:border-amber-400"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={() => setShowAddForm(false)}
              className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-600 font-semibold cursor-pointer"
            >
              {t('journal:geofence.cancel', 'Huỷ')}
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-xl bg-[var(--taio-brand)] hover:bg-[var(--taio-brand-hover)] text-[var(--taio-on-brand)] font-bold flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{t('journal:geofence.savePlace', 'Lưu địa điểm')}</span>
            </button>
          </div>
        </form>
      )}

      {/* Places List */}
      {savedPlaces.length === 0 ? (
        <div className="p-6 text-center text-xs text-slate-500 bg-slate-50 rounded-2xl border border-slate-200">
          {t('journal:geofence.noPlacesYet', 'Chưa có địa điểm nào. Bấm "+ Thêm địa điểm" khi bạn đang ở nơi cần nhắc.')}
        </div>
      ) : (
        <div className="space-y-3">
          {savedPlaces.map(p => (
            <div
              key={p.id}
              className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h4 className="text-sm font-bold text-slate-900">{p.name}</h4>
                    {p.isMonitoring && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold flex items-center gap-1">
                        <Radio className="w-2.5 h-2.5 animate-pulse text-emerald-600" />
                        <span>{t('journal:geofence.monitoringOn', 'Đang giám sát')}</span>
                      </span>
                    )}
                    {p.isCurrentLocation && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 border border-blue-200 font-bold">
                        {t('journal:geofence.atThisPlace', 'Đang ở đây')}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {p.address ? `${p.address} • ` : ''}
                    {p.radiusMeters}m
                    {typeof p.latitude === 'number' && typeof p.longitude === 'number'
                      ? ` • (${p.latitude.toFixed(4)}, ${p.longitude.toFixed(4)})`
                      : ''}
                  </p>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => onToggleMonitoring(p.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold border transition-all cursor-pointer ${
                      p.isMonitoring
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200'
                    }`}
                  >
                    {p.isMonitoring
                      ? t('journal:geofence.disableMonitoring', 'Tắt giám sát')
                      : t('journal:geofence.enableMonitoring', 'Bật giám sát')}
                  </button>
                  <button
                    type="button"
                    title={t('journal:geofence.deletePlace', 'Xoá địa điểm')}
                    onClick={() => onDeletePlace(p.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* If-then Rules */}
              <div className="space-y-1.5 pt-2 border-t border-slate-100">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-slate-500">
                    {t('journal:geofence.rulesTitle', 'Quy tắc tự động If-Then:')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setRulePlaceId(rulePlaceId === p.id ? null : p.id)}
                    className="text-[11px] font-semibold text-amber-700 hover:underline cursor-pointer"
                  >
                    {t('journal:geofence.addRule', '+ Thêm quy tắc')}
                  </button>
                </div>

                {p.rules.map(r => (
                  <div
                    key={r.id}
                    className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`font-bold shrink-0 ${isCool ? 'text-blue-600' : 'text-[var(--taio-brand)]'}`}>
                        {r.trigger === 'arrive'
                          ? t('journal:geofence.triggerArrive', 'Khi ĐẾN')
                          : t('journal:geofence.triggerLeave', 'Khi RỜI')}:
                      </span>
                      <span className="truncate font-medium">
                        {r.actionType === 'remind_task'
                          ? `${t('journal:geofence.actionRemind', 'Nhắc việc')}: "${r.taskTitle}"`
                          : r.actionType === 'auto_done'
                          ? `${t('journal:geofence.actionAutoDone', 'Đánh dấu xong (Hỏi xác nhận)')}: "${r.taskTitle}"`
                          : `${t('journal:geofence.actionTimeSegment', 'Mở đoạn thời gian')}: "${r.taskTitle}"`}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemoveRule(p, r.id)}
                      className="text-slate-400 hover:text-rose-600 p-0.5 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}

                {rulePlaceId === p.id && (
                  <div className="p-2.5 rounded-xl bg-amber-50/60 border border-amber-200 space-y-2 text-xs">
                    <div className="grid grid-cols-2 gap-1.5">
                      <select
                        value={ruleTrigger}
                        onChange={(e) => setRuleTrigger(e.target.value as 'arrive' | 'leave')}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs"
                      >
                        <option value="arrive">{t('journal:geofence.triggerArrive', 'Khi ĐẾN')}</option>
                        <option value="leave">{t('journal:geofence.triggerLeave', 'Khi RỜI')}</option>
                      </select>
                      <select
                        value={ruleAction}
                        onChange={(e) => setRuleAction(e.target.value as 'remind_task' | 'auto_done' | 'time_segment')}
                        className="px-2 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 text-xs"
                      >
                        <option value="remind_task">{t('journal:geofence.actionRemind', 'Nhắc việc')}</option>
                        <option value="time_segment">{t('journal:geofence.actionTimeSegment', 'Mở đoạn thời gian')}</option>
                        <option value="auto_done">{t('journal:geofence.actionAutoDone', 'Đánh dấu xong (Hỏi xác nhận)')}</option>
                      </select>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={ruleTaskTitle}
                        onChange={(e) => setRuleTaskTitle(e.target.value)}
                        placeholder={t('journal:geofence.taskTitlePlaceholder', 'Tên việc hoặc hoạt động...')}
                        className="flex-1 min-w-0 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-slate-800 outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => handleAddRule(p)}
                        className="px-3 py-1.5 rounded-lg bg-[var(--taio-brand)] text-[var(--taio-on-brand)] font-bold cursor-pointer shrink-0"
                      >
                        {t('journal:geofence.addRuleBtn', 'Thêm')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
