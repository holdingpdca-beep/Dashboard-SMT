import { useState, useEffect } from 'react'
import api from '../utils/api'
import toast from 'react-hot-toast'
import { Save, RefreshCw, MessageCircle, ExternalLink } from 'lucide-react'

// Pratinjau normalisasi nomor (samakan dengan logika server di pengaturanController).
function previewNomor(input) {
  if (!input) return ''
  let d = String(input).replace(/\D/g, '')
  if (!d) return ''
  if (d.startsWith('0')) d = '62' + d.slice(1)
  else if (d.startsWith('8')) d = '62' + d
  return d
}

export default function Pengaturan() {
  const [nomor, setNomor] = useState('')
  const [pesan, setPesan] = useState('')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const muat = async () => {
    setLoading(true)
    try {
      const { data } = await api.get('/pengaturan')
      setNomor(data?.data?.whatsappNumber || '')
      setPesan(data?.data?.whatsappMessage || '')
    } catch {
      toast.error('Gagal memuat pengaturan')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { muat() }, [])

  const simpan = async (e) => {
    e.preventDefault()
    setSaving(true)
    try {
      const { data } = await api.put('/pengaturan', { whatsappNumber: nomor, whatsappMessage: pesan })
      setNomor(data?.data?.whatsappNumber || '')
      setPesan(data?.data?.whatsappMessage || '')
      toast.success('Pengaturan berhasil disimpan')
    } catch (err) {
      toast.error(err.response?.data?.message || 'Gagal menyimpan pengaturan')
    } finally {
      setSaving(false)
    }
  }

  const nomorPreview = previewNomor(nomor)
  const linkPreview = nomorPreview
    ? `https://wa.me/${nomorPreview}${pesan ? `?text=${encodeURIComponent(pesan)}` : ''}`
    : ''

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <RefreshCw className="w-6 h-6 text-gold-500 animate-spin" />
      </div>
    )
  }

  return (
    <div className="max-w-2xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-brown-800 dark:text-gold-200 flex items-center gap-2">
          <MessageCircle className="w-5 h-5 text-gold-500" /> Pengaturan
        </h1>
        <p className="text-sm text-brown-500 dark:text-brown-400 mt-1">
          Atur kontak WhatsApp yang tampil sebagai tombol di halaman Katalog Elektronik publik.
        </p>
      </div>

      <form onSubmit={simpan} className="card p-5 space-y-5">
        <div>
          <label className="label">Nomor WhatsApp</label>
          <input
            className="input-field"
            type="tel"
            inputMode="numeric"
            placeholder="Contoh: 0812-3456-7890"
            value={nomor}
            onChange={e => setNomor(e.target.value)}
          />
          <p className="text-xs text-brown-400 dark:text-brown-500 mt-1">
            Boleh pakai format <code>0812...</code> atau <code>+62...</code> — otomatis dirapikan.
            {nomorPreview
              ? <> Akan dipakai sebagai: <span className="font-semibold text-brown-700 dark:text-gold-300">{nomorPreview}</span></>
              : ' Kosongkan untuk menyembunyikan tombol WhatsApp.'}
          </p>
        </div>

        <div>
          <label className="label">Pesan Awal (opsional)</label>
          <textarea
            className="input-field min-h-[90px]"
            rows={3}
            maxLength={500}
            placeholder="Pesan otomatis yang terisi saat pelanggan membuka WhatsApp"
            value={pesan}
            onChange={e => setPesan(e.target.value)}
          />
          <p className="text-xs text-brown-400 dark:text-brown-500 mt-1">{pesan.length}/500 karakter</p>
        </div>

        {linkPreview && (
          <div className="rounded-lg bg-beige dark:bg-brown-800/40 border border-brown-100 dark:border-brown-800 p-3">
            <p className="text-xs text-brown-400 dark:text-brown-500 mb-1 uppercase tracking-wide font-semibold">Pratinjau tautan</p>
            <a
              href={linkPreview}
              target="_blank"
              rel="noopener noreferrer"
              className="text-sm text-[#128C7E] dark:text-[#25D366] font-medium break-all inline-flex items-center gap-1 hover:underline"
            >
              {linkPreview} <ExternalLink className="w-3.5 h-3.5 shrink-0" />
            </a>
          </div>
        )}

        <div className="flex gap-3 pt-1">
          <button type="submit" className="btn-primary flex items-center gap-2" disabled={saving}>
            <Save className="w-4 h-4" /> {saving ? 'Menyimpan...' : 'Simpan'}
          </button>
          <button type="button" className="btn-outline" onClick={muat} disabled={saving}>
            Batal
          </button>
        </div>
      </form>
    </div>
  )
}
