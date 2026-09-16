import { Outlet } from "react-router-dom";
import Sidebar from "./Sidebar";
import DataSourceBanner from "./DataSourceBanner";

export default function Layout() {
  return (
    <div className="flex h-screen overflow-hidden bg-slate-950">
      <Sidebar />
      <div className="flex flex-1 flex-col overflow-hidden">
        <DataSourceBanner />
        <main className="flex-1 overflow-y-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
