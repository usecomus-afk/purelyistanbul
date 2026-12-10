"use client";

import { useEffect, useState } from "react";
import { XeniosStore } from "@/lib/store";
import type { Hotel } from "@/lib/types";
import { PurelyRemoteHubPanel } from "@/components/cockpit/purely-remote-hub-panel";

export default function HotelPortalRemoteHubPage() {
  const [hotels, setHotels] = useState<Hotel[]>(() => XeniosStore.getHotels());
  const [activeHotelId, setActiveHotelId] = useState<string>(() =>
    XeniosStore.getActiveHotelId()
  );

  useEffect(() => {
    const refresh = () => {
      setHotels(XeniosStore.getHotels());
      setActiveHotelId(XeniosStore.getActiveHotelId());
    };
    refresh();
    window.addEventListener("xenios_hotels_updated", refresh);
    return () => window.removeEventListener("xenios_hotels_updated", refresh);
  }, []);

  const activeHotel = hotels.find((h) => h.id === activeHotelId) || hotels[0];
  const scopedHotels = activeHotel ? [activeHotel] : hotels;

  return (
    <div data-comus-dashboard className="rounded-2xl bg-[#F6F1E8]/95 p-3.5 sm:p-5 text-[#2C2C1A]">
      <style>{`
        [data-comus-dashboard] .comus-card {
          background: #FFFCFA;
          border: 1px solid #C8C4B0;
          border-radius: 12px;
          padding: 1rem;
          min-width: 0;
          box-shadow: 0 4px 20px rgba(44, 44, 26, 0.04);
        }
        [data-comus-dashboard] .comus-btn-primary {
          background: #3B6D11;
          color: #ffffff;
          border: 1px solid #3B6D11;
          padding: 0.6rem 1rem;
          border-radius: 8px;
          font-size: 0.82rem;
          font-weight: 500;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.45rem;
          cursor: pointer;
        }
        [data-comus-dashboard] .comus-btn-terracotta {
          background: #C1622F;
          color: #ffffff;
          border: 1px solid #C1622F;
          padding: 0.6rem 1rem;
          border-radius: 8px;
          font-size: 0.82rem;
          font-weight: 500;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.45rem;
          cursor: pointer;
        }
        [data-comus-dashboard] .comus-btn-ghost {
          background: #FFFCFA;
          color: #2C2C1A;
          border: 1px solid #C8C4B0;
          padding: 0.58rem 1rem;
          border-radius: 8px;
          font-size: 0.82rem;
          font-weight: 500;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 0.45rem;
          cursor: pointer;
        }
        [data-comus-dashboard] .comus-input {
          font-size: 16px;
          border: 1px solid #C8C4B0;
          border-radius: 8px;
          padding: 0.55rem 0.8rem;
          color: #2C2C1A;
          background: #FFFCFA;
          width: 100%;
          min-width: 0;
        }
        [data-comus-dashboard] .comus-label {
          display: block;
          font-size: 0.72rem;
          font-weight: 500;
          letter-spacing: 0.07em;
          text-transform: uppercase;
          color: #6B6B55;
          margin-bottom: 0.3rem;
        }
        [data-comus-dashboard] .comus-badge {
          display: inline-flex;
          align-items: center;
          gap: 0.45rem;
          background: #EAF3DE;
          color: #3B6D11;
          font-size: 0.72rem;
          font-weight: 600;
          padding: 0.35rem 0.7rem;
          border-radius: 8px;
          border: 1px solid #C0DD97;
        }
        [data-comus-dashboard] .comus-badge-dot {
          width: 6px;
          height: 6px;
          border-radius: 2px;
          background: #639922;
        }
        [data-comus-dashboard] .comus-hairline-grid {
          display: grid;
          gap: 1px;
          background: #C8C4B0;
          border: 1px solid #C8C4B0;
          border-radius: 12px;
          overflow: hidden;
        }
        [data-comus-dashboard] .comus-hairline-cell {
          background: #FFFCFA;
          min-width: 0;
        }
      `}</style>
      <PurelyRemoteHubPanel hotels={scopedHotels} />
    </div>
  );
}
