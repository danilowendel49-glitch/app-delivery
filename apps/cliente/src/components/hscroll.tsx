import { forwardRef, useEffect, useImperativeHandle, useRef, type ComponentRef } from "react";
import { Platform, ScrollView, type ScrollViewProps } from "react-native";

/**
 * Lista que rola para o lado. No celular é a rolagem normal com o dedo.
 * No computador (versão web) também dá para arrastar com o mouse, como no celular:
 * sem isso as categorias e os banners ficavam "cortados", sem como puxar.
 */
type Props = ScrollViewProps & {
  /** Largura de cada "página" (banners): ao soltar o mouse, encaixa na página mais perto. */
  pageWidth?: number;
};

export const HScroll = forwardRef<ComponentRef<typeof ScrollView>, Props>(function HScroll({ pageWidth, ...props }, ref) {
  const inner = useRef<ComponentRef<typeof ScrollView>>(null);
  useImperativeHandle(ref, () => inner.current as ComponentRef<typeof ScrollView>);

  const pageRef = useRef(pageWidth);
  pageRef.current = pageWidth;

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const el = (inner.current as unknown as { getScrollableNode?: () => HTMLElement | null })?.getScrollableNode?.();
    if (!el) return;
    // O encaixe (banners) pode vir do próprio ScrollView; guardamos para devolver depois de arrastar
    const snap = el.style.scrollSnapType;
    el.style.userSelect = "none"; // arrastar não pode pintar o texto de azul
    let down = false;
    let moved = false;
    let startX = 0;
    let startLeft = 0;
    const onDown = (e: PointerEvent) => {
      if (e.pointerType !== "mouse" || e.button !== 0) return;
      down = true;
      moved = false;
      startX = e.clientX;
      startLeft = el.scrollLeft;
    };
    const onMove = (e: PointerEvent) => {
      if (!down) return;
      const dx = e.clientX - startX;
      if (!moved && Math.abs(dx) > 5) {
        moved = true;
        el.style.scrollSnapType = "none";
        el.style.cursor = "grabbing";
      }
      if (moved) el.scrollLeft = startLeft - dx;
    };
    const onUp = () => {
      if (!down) return;
      down = false;
      el.style.cursor = "";
      el.style.scrollSnapType = snap;
      // Banners: ao soltar, vai para o banner seguinte (ou anterior) conforme o lado que arrastou
      const page = pageRef.current;
      if (moved && page) {
        const from = Math.round(startLeft / page);
        const dragged = el.scrollLeft - startLeft;
        const to = Math.abs(dragged) > page * 0.15 ? from + Math.sign(dragged) : from;
        el.scrollLeft = Math.max(0, Math.min(el.scrollWidth - el.clientWidth, to * page));
      }
    };
    // Depois de arrastar, o soltar do mouse não pode abrir o banner/loja que estava embaixo
    const onClick = (e: MouseEvent) => {
      if (moved) {
        e.stopPropagation();
        e.preventDefault();
        moved = false;
      }
    };
    el.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    el.addEventListener("click", onClick, true);
    return () => {
      el.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      el.removeEventListener("click", onClick, true);
    };
  }, []);

  return <ScrollView ref={inner} horizontal showsHorizontalScrollIndicator={false} {...props} />;
});
