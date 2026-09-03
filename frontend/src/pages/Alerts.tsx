import React, { useEffect } from "react";
import { useAlertStore } from "../store/alertStore";

const SEVERITY_COLOR: Record<string, string> = {
  LOW: "bg-gray-100 text-gray-700",
  MEDIUM: "bg-yellow-100 text-yellow-800",
  HIGH: "bg-orange-100 text-orange-800",
  CRITICAL: "bg-red-100 text-red-800",
};

const STATUS_COLOR: Record<string, string> = {
  OPEN: "bg-blue-100 text-blue-800",
  INVESTIGATING: "bg-purple-100 text-purple-800",
  ESCALATED: "bg-red-100 text-red-800",
  CLOSED: "bg-green-100 text-green-800",
  FALSE_POSITIVE: "bg-gray-100 text-gray-500",
};

export default function Alerts() {
  const { alerts, loading, error, fetchAlerts, updateAlert } = useAlertStore();

  useEffect(() => {
    fetchAlerts({ status: "OPEN", size: "50" });
  }, []);

  if (loading) return <div className="p-8">Yükleniyor...</div>;
  if (error) return <div className="p-8 text-red-600">Hata: {error}</div>;

  return (
    <main className="p-6">
      <h1 className="text-2xl font-bold mb-4">Uyarı Yönetimi</h1>
      <div className="overflow-x-auto bg-white rounded-xl shadow">
        <table className="min-w-full text-sm">
          <thead className="bg-gray-50 border-b text-left">
            <tr>
              {["KPN Kodu", "Açıklama", "Şiddet", "Durum", "Tarih", "İşlem"].map((h) => (
                <th key={h} className="px-4 py-3 font-medium text-gray-600">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y">
            {alerts.map((a) => (
              <tr key={a.id} className="hover:bg-gray-50">
                <td className="px-4 py-3 font-mono font-semibold text-blue-700">{a.kpn_code}</td>
                <td className="px-4 py-3 max-w-xs truncate text-gray-600">{a.kpn_description}</td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${SEVERITY_COLOR[a.severity]}`}>
                    {a.severity}
                  </span>
                </td>
                <td className="px-4 py-3">
                  <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_COLOR[a.status]}`}>
                    {a.status}
                  </span>
                </td>
                <td className="px-4 py-3 text-gray-500">
                  {new Date(a.created_at).toLocaleString("tr-TR")}
                </td>
                <td className="px-4 py-3">
                  <button
                    className="text-xs text-indigo-600 hover:underline"
                    onClick={() => updateAlert(a.id, { status: "INVESTIGATING" })}
                  >
                    İncele
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  );
}
