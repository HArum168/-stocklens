'use client';
import { useApp } from '@/components/Providers';
import { ASSET_TYPES, assetType } from '@/lib/assets';

const ICON = { stock: '🏢', gold: '🥇', forex: '💱' };

export function AssetBadge({ asset }) {
  const { t } = useApp();
  const type = assetType(asset);
  return <span className="asset-badge">{ICON[type]} {t(type)}</span>;
}

// ปุ่มเลือกประเภทสินทรัพย์ พร้อมจำนวนตัวในแต่ละประเภท
export default function AssetFilter({ assets, value, onChange }) {
  const { t } = useApp();
  const count = (k) => (k === 'all' ? assets.length : assets.filter((a) => assetType(a) === k).length);
  return (
    <div className="tabs" role="group" aria-label={t('assetType')}>
      {['all', ...ASSET_TYPES].map((k) => (
        <button key={k} type="button" aria-pressed={value === k} className={`tab ${value === k ? 'active' : ''}`} onClick={() => onChange(k)}>
          {ICON[k] ? `${ICON[k]} ` : ''}{t(k)} ({count(k)})
        </button>
      ))}
    </div>
  );
}
