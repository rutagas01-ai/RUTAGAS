import React, { useEffect, useRef, useState } from 'react';
import { Lock, Send } from 'lucide-react';
import type { AppRole, Message } from '../types/rutagas';
import { formatTimeShort } from '../utils/geoAndCrypto';

interface OrderChatProps {
  orderId: string;
  messages: Message[];
  currentUserId: string;
  currentRole: AppRole;
  currentName: string;
  onSend: (orderId: string, senderId: string, senderRole: AppRole, senderName: string, text: string) => void;
  title?: string;
}

export const OrderChat: React.FC<OrderChatProps> = ({
  orderId,
  messages,
  currentUserId,
  currentRole,
  currentName,
  onSend,
  title = 'Chat privado del pedido',
}) => {
  const [draft, setDraft] = useState('');
  const endRef = useRef<HTMLDivElement | null>(null);
  const orderMessages = messages.filter((m) => m.orderId === orderId);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [orderMessages.length]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.trim()) return;
    onSend(orderId, currentUserId, currentRole, currentName, draft);
    setDraft('');
  };

  const quickReplies =
    currentRole === 'conductor'
      ? ['Ya salí hacia tu dirección', 'Estoy en la portería', 'Llegué al punto']
      : ['Bajo en un minuto', 'Estoy en la entrada principal', 'Gracias, te espero'];

  return (
    <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 bg-slate-50/70">
        <div>
          <h4 className="text-sm font-bold text-[#0B1F3A]">{title}</h4>
          <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
            <Lock className="w-3 h-3 text-slate-400" />
            <span>Números ocultos para proteger tu privacidad</span>
          </p>
        </div>
        <span className="text-xs font-mono text-slate-500 tabular-nums">{orderId}</span>
      </div>

      <div className="max-h-56 overflow-y-auto p-4 space-y-2.5 bg-[#F8FAFC]">
        {orderMessages.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">
            Aún no hay mensajes. Escribe para coordinar la entrega sin compartir tu teléfono.
          </p>
        ) : (
          orderMessages.map((msg) => {
            const isMine = msg.senderRole === currentRole && msg.senderId === currentUserId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-sm leading-snug ${
                    isMine
                      ? 'bg-[#0B1F3A] text-white rounded-br-sm'
                      : 'bg-white border border-slate-200 text-[#0B1F3A] rounded-bl-sm'
                  }`}
                >
                  <p className={`text-[10px] font-semibold mb-0.5 ${isMine ? 'text-[#F5B700]' : 'text-slate-500'}`}>
                    {msg.senderName} · {msg.senderRole === 'conductor' ? 'Conductor' : msg.senderRole === 'admin' ? 'Soporte' : 'Cliente'}
                  </p>
                  <p>{msg.text}</p>
                </div>
                <span className="text-[10px] text-slate-400 mt-0.5 tabular-nums">
                  {formatTimeShort(msg.createdAt)}
                </span>
              </div>
            );
          })
        )}
        <div ref={endRef} />
      </div>

      <div className="px-3 pt-2.5 pb-1.5 bg-white border-t border-slate-100 flex gap-1.5 overflow-x-auto">
        {quickReplies.map((text) => (
          <button
            key={text}
            type="button"
            onClick={() => onSend(orderId, currentUserId, currentRole, currentName, text)}
            className="text-[11px] font-medium text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 px-2.5 py-1.5 rounded-lg whitespace-nowrap shrink-0 transition-colors cursor-pointer"
          >
            {text}
          </button>
        ))}
      </div>

      <form onSubmit={handleSubmit} className="p-3 bg-white flex items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={500}
          placeholder="Escribe un mensaje..."
          className="flex-1 h-11 rounded-xl border border-slate-200 px-3.5 text-sm text-[#0B1F3A] placeholder:text-slate-400 focus:outline-none focus:border-[#0B1F3A]"
        />
        <button
          type="submit"
          aria-label="Enviar mensaje"
          disabled={!draft.trim()}
          className="h-11 w-11 rounded-xl bg-[#F5B700] text-[#0B1F3A] flex items-center justify-center shrink-0 hover:bg-[#FACC15] disabled:opacity-40 transition-colors cursor-pointer"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
};
