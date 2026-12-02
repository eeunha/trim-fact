"use client";

import { useSyncExternalStore } from "react";
import { ArrowUp } from "lucide-react";

/** 이만큼(px) 이상 내려가면 바로 버튼을 보여준다. (조금만 내려가도 보이도록 작게 둔다) */
const SHOW_AFTER_PX = 20;

function subscribe(onChange: () => void) {
  window.addEventListener("scroll", onChange, { passive: true });
  return () => window.removeEventListener("scroll", onChange);
}

const isScrolledDown = () => window.scrollY > SHOW_AFTER_PX;
// 서버 렌더링 때는 스크롤 위치를 알 수 없으므로 숨긴 상태로 시작한다.
const isScrolledDownOnServer = () => false;

/** 화면 우측 하단의 "맨 위로" 버튼. 어느 정도 스크롤했을 때만 나타난다. */
export default function ScrollToTopButton() {
  const visible = useSyncExternalStore(subscribe, isScrolledDown, isScrolledDownOnServer);

  return (
    <button
      type="button"
      onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
      aria-label="맨 위로"
      title="맨 위로"
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
      className={`fixed right-4 bottom-4 z-20 rounded-full bg-emerald-600 p-3 text-white shadow-lg transition-all duration-200 hover:bg-emerald-700 sm:right-6 sm:bottom-6 ${
        visible ? "translate-y-0 opacity-100" : "pointer-events-none translate-y-2 opacity-0"
      }`}
    >
      <ArrowUp className="h-5 w-5" aria-hidden />
    </button>
  );
}
