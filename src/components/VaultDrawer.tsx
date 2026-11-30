import {useEffect} from 'react';
import {Trash2, X} from 'lucide-react';
import type {JewelryPiece} from '../types';
import {formatCurrency} from '../utils/finance';
import {ResilientImage} from './ResilientImage';

interface VaultDrawerProps {
  isOpen: boolean;
  pieces: JewelryPiece[];
  onClose: () => void;
  onRemoveSaved: (pieceId: string) => void;
  onInspectPiece: (piece: JewelryPiece) => void;
  onQuickAdd: (piece: JewelryPiece) => void;
}

export function VaultDrawer({
  isOpen,
  pieces,
  onClose,
  onRemoveSaved,
  onInspectPiece,
  onQuickAdd,
}: VaultDrawerProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Private Vault"
      className="fixed inset-0 z-50 flex justify-end bg-[#3C1E0E]/45 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md h-full bg-[#FFFBF9] border-l border-[#E4C8BC] shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-6 py-5 bg-[#FDF5F2] border-b border-[#E4C8BC] flex items-center justify-between">
          <div>
            <h2 className="font-display text-2xl font-medium text-[#522B14]">Private Vault</h2>
            <p className="text-xs text-[#78523B] tabular-nums">
              {pieces.length} {pieces.length === 1 ? 'saved piece' : 'saved pieces'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close private vault"
            className="w-10 h-10 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {pieces.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center px-8 text-center">
            <p className="font-display text-2xl text-[#522B14]">No pieces saved yet</p>
            <p className="mt-2 text-sm text-[#78523B] leading-relaxed">
              Curate your personal shortlist by selecting the heart icon on any creation.
            </p>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto px-6 divide-y divide-[#EFE0D8]">
            {pieces.map((piece) => (
              <div key={piece.id} className="py-5 flex gap-4">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onInspectPiece(piece);
                  }}
                  className="w-20 aspect-square shrink-0 overflow-hidden bg-[#F6E2DA] border border-[#E4C8BC] cursor-pointer"
                >
                  <ResilientImage
                    src={piece.image}
                    alt={piece.imageAlt}
                    title={piece.name}
                    className="w-full h-full object-cover"
                  />
                </button>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onInspectPiece(piece);
                      }}
                      className="font-display text-lg text-[#522B14] hover:text-[#8C5A2B] transition-colors text-left truncate cursor-pointer"
                    >
                      {piece.name}
                    </button>
                    <button
                      type="button"
                      onClick={() => onRemoveSaved(piece.id)}
                      aria-label={`Remove ${piece.name} from private vault`}
                      className="p-1 text-[#9E7B67] hover:text-[#522B14] cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <p className="text-xs text-[#78523B] mt-0.5 tabular-nums">
                    {piece.category} · {formatCurrency(piece.price)}
                  </p>
                  <div className="mt-3">
                    <button
                      type="button"
                      onClick={() => {
                        onQuickAdd(piece);
                      }}
                      className="text-xs font-medium text-[#8C5A2B] border-b border-[#B6824B]/70 hover:border-[#8C5A2B] pb-0.5 cursor-pointer"
                    >
                      Move to Bag
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
