import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import Layout from "@/components/Layout";
import Dashboard from "@/pages/Dashboard";
import Live from "@/pages/Live";
import Graph from "@/pages/Graph";
import AlertsPage from "@/pages/AlertsPage";
import CaseDetail from "@/pages/CaseDetail";
import AccountProfile from "@/pages/AccountProfile";
import Analytics from "@/pages/Analytics";
import ApiDocs from "@/pages/ApiDocs";
import KpnGuide from "@/pages/KpnGuide";
import WatchlistPage from "@/pages/WatchlistPage";

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Layout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard" element={<Dashboard />} />
          <Route path="live" element={<Live />} />
          <Route path="graph" element={<Graph />} />
          <Route path="graph/:iban" element={<Graph />} />
          <Route path="alerts" element={<AlertsPage />} />
          <Route path="cases/:caseId" element={<CaseDetail />} />
          <Route path="accounts/:iban" element={<AccountProfile />} />
          <Route path="analytics" element={<Analytics />} />
          <Route path="api-docs" element={<ApiDocs />} />
          <Route path="kpn-guide" element={<KpnGuide />} />
          <Route path="watchlist" element={<WatchlistPage />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}
