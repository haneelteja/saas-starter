import type { ReactNode } from "react";
import { PlatformDataProvider } from "./PlatformData";

export default function PlatformLayout({ children }: { children: ReactNode }) {
  return <PlatformDataProvider>{children}</PlatformDataProvider>;
}
