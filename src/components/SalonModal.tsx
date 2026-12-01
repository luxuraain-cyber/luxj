import {useEffect, useState, type FormEvent} from 'react';
import {CheckCircle2, X} from 'lucide-react';
import {BRAND_NAME} from '../data/catalog';

interface SalonModalProps {
  mode: 'consultation' | 'care' | null;
  onClose: () => void;
}

export function SalonModal({mode, onClose}: SalonModalProps) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [occasion, setOccasion] = useState('Bridal & Reception Suite');
  const [format, setFormat] = useState('Virtual Video Atelier');
  const [preferredDate, setPreferredDate] = useState('');
  const [notes, setNotes] = useState('');
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);

  useEffect(() => {
    if (!mode) return;
    setConfirmedRef(null);
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onClose]);

  if (!mode) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !email.trim()) return;
    setConfirmedRef(`SALON-${Math.floor(100 + Math.random() * 900)}`);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'consultation' ? 'Private Salon Consultation' : 'Lustre Care Guide'}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#3C1E0E]/45 backdrop-blur-sm p-4 sm:p-6 overflow-y-auto"
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl bg-[#FFFBF9] border border-[#E4C8BC] shadow-2xl p-6 sm:p-8 my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-[#E4C8BC]">
          <div>
            <h2 className="font-display text-3xl font-medium text-[#522B14]">
              {mode === 'consultation'
                ? 'Private Styling Consultation'
                : 'Atelier Care & Lustre Guarantee'}
            </h2>
            <p className="mt-1 text-sm text-[#78523B]">
              {mode === 'consultation'
                ? 'One-on-one pairing guidance for bridal, gala, and heirloom travel suites.'
                : 'Preserving your anti-tarnish artificial jewellery pieces for years of radiance.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 inline-flex items-center justify-center text-[#78523B] hover:text-[#522B14] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {mode === 'care' ? (
          <div className="mt-6 space-y-5 text-sm text-[#6E4934] leading-relaxed">
            <div>
              <h3 className="text-base font-medium text-[#522B14]">01. Daily Ritual & Storage</h3>
              <p className="mt-1.5">
                Apply fragrance, hairspray, and lotions before fastening your jewellery. After wear,
                buff gently with the complimentary chamois cloth and place each piece individually
                in its blush velvet compartment to prevent stone abrasion.
              </p>
            </div>
            <div>
              <h3 className="text-base font-medium text-[#522B14]">
                02. Two-Year Lustre Guarantee
              </h3>
              <p className="mt-1.5">
                Every {BRAND_NAME} piece includes two years of coverage against plating dullness,
                clasp fatigue, or loosened pavé stones. Simply reference your order number to arrange
                complimentary atelier re-plating.
              </p>
            </div>
            <div>
              <h3 className="text-base font-medium text-[#522B14]">
                03. Hypoallergenic Assurance
              </h3>
              <p className="mt-1.5">
                All ear posts and bases are crafted in hypoallergenic skin-safe alloy with
                anti-tarnish e-coating, independently certified 100% free of nickel, lead, and
                cadmium.
              </p>
            </div>
            <div className="pt-4 border-t border-[#E4C8BC] flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-6 py-2 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
              >
                Close Guide
              </button>
            </div>
          </div>
        ) : confirmedRef ? (
          <div className="mt-6 space-y-5">
            <div className="flex items-center gap-2.5 text-[#8C5A2B]">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              <span className="text-sm font-medium tabular-nums">
                Appointment Reserved · Reference {confirmedRef}
              </span>
            </div>
            <p className="text-sm text-[#6E4934] leading-relaxed">
              Our senior stylist will confirm your {format.toLowerCase()} session for{' '}
              <span className="text-[#522B14] font-medium">{occasion}</span> via {email} within two
              business hours.
            </p>
            <div className="pt-4 border-t border-[#E4C8BC] flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-6 py-2 text-sm font-medium border border-[#5A3118] text-[#522B14] hover:bg-[#5A3118] hover:text-[#FFFBF9] transition-colors cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="salon-name" className="block text-xs text-[#78523B] mb-1.5">
                  Your Name
                </label>
                <input
                  id="salon-name"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Eleanor Vance"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                />
              </div>
              <div>
                <label htmlFor="salon-email" className="block text-xs text-[#78523B] mb-1.5">
                  Email Address
                </label>
                <input
                  id="salon-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="eleanor@domain.com"
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="salon-occasion" className="block text-xs text-[#78523B] mb-1.5">
                  Occasion
                </label>
                <select
                  id="salon-occasion"
                  value={occasion}
                  onChange={(e) => setOccasion(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                >
                  <option value="Bridal & Reception Suite">Bridal & Reception Suite</option>
                  <option value="Evening Gala Pairing">Evening Gala Pairing</option>
                  <option value="Travel Replica Curation">Travel Replica Curation</option>
                  <option value="Private Gift Selection">Private Gift Selection</option>
                </select>
              </div>
              <div>
                <label htmlFor="salon-format" className="block text-xs text-[#78523B] mb-1.5">
                  Consultation Format
                </label>
                <select
                  id="salon-format"
                  value={format}
                  onChange={(e) => setFormat(e.target.value)}
                  className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
                >
                  <option value="Virtual Video Atelier">Virtual Video Atelier</option>
                  <option value="Flagship Private Salon">Flagship Private Salon</option>
                  <option value="Telephone Concierge">Telephone Concierge</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="salon-date" className="block text-xs text-[#78523B] mb-1.5">
                Preferred Date (Optional)
              </label>
              <input
                id="salon-date"
                type="date"
                value={preferredDate}
                onChange={(e) => setPreferredDate(e.target.value)}
                className="w-full min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] focus:outline-none focus:border-[#8C5A2B]"
              />
            </div>

            <div>
              <label htmlFor="salon-notes" className="block text-xs text-[#78523B] mb-1.5">
                Styling Notes or Neckline Details
              </label>
              <textarea
                id="salon-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Share dress neckline, preferred finish tone, or timeline..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#FFFDFC] border border-[#DFC1B4] text-[#522B14] placeholder:text-[#A48372] focus:outline-none focus:border-[#8C5A2B]"
              />
            </div>

            <div className="pt-2 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 py-2 text-sm text-[#78523B] hover:text-[#522B14] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-6 py-2.5 text-sm font-medium bg-[#5A3118] text-[#FFFBF9] hover:bg-[#734020] transition-colors cursor-pointer"
              >
                Request Appointment
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
