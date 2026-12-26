import React from 'react';
import type { StationDTO } from '../api/types';

interface StationCardProps {
  stations: StationDTO[];
  onBookSlot: (station: StationDTO, slotStart: string) => void;
  disabled?: boolean;
}

export const StationCard: React.FC<StationCardProps> = ({ stations, onBookSlot, disabled }) => {
  if (!stations || stations.length === 0) return null;

  return (
    <section className="station-list" aria-label="推荐附近在招站点" data-testid="station-card-list">
      <div className="station-list__title">附近在招站点 · 点击时段一键预约</div>
      {stations.map((station) => (
        <article key={station.id} className="station-card" data-testid={`station-card-${station.id}`}>
          <div className="station-card__head">
            <h3 className="station-card__name">{station.name}</h3>
            <div className="station-card__meta">
              {typeof station.distance_km === 'number' && (
                <span className="meta-pill">距您约 {station.distance_km.toFixed(1)} km</span>
              )}
              <span className="meta-pill meta-pill--accent">在招 {station.open_quota} 人</span>
            </div>
          </div>
          <p className="station-card__addr">
            {station.district} · {station.address}
          </p>
          <div className="station-card__slots">
            {(station.slots && station.slots.length > 0
              ? station.slots
              : [
                  {
                    station_id: station.id,
                    slot_start: new Date(Date.now() + 86_400_000).toISOString(),
                    slot_label: '明天 10:00-11:00',
                    remaining_seats: 3,
                  },
                ]
            ).map((slot) => (
              <button
                key={`${station.id}-${slot.slot_start}`}
                type="button"
                className="slot-btn"
                disabled={disabled || slot.remaining_seats <= 0}
                onClick={() => onBookSlot(station, slot.slot_start)}
                data-testid={`book-slot-${station.id}`}
              >
                <span className="slot-btn__time">{slot.slot_label || slot.slot_start}</span>
                <span className="slot-btn__seats">
                  {slot.remaining_seats > 0 ? `余 ${slot.remaining_seats} 位 · 立即预约` : '已约满'}
                </span>
              </button>
            ))}
          </div>
        </article>
      ))}
    </section>
  );
};
