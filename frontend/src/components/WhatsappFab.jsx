import { useState, useEffect } from 'react'
import api from '../utils/api'

// Tombol WhatsApp mengambang untuk halaman katalog publik.
// Nomor & pesan diambil dari endpoint publik /pengaturan/publik
// (bisa diubah admin lewat halaman Pengaturan tanpa deploy ulang).
// Jika nomor kosong, tombol tidak ditampilkan.
export default function WhatsappFab() {
  const [nomor, setNomor] = useState('')
  const [pesan, setPesan] = useState('')

  useEffect(() => {
    let aktif = true
    api.get('/pengaturan/publik')
      .then(({ data }) => {
        if (!aktif) return
        setNomor(data?.data?.whatsappNumber || '')
        setPesan(data?.data?.whatsappMessage || '')
      })
      .catch(() => { /* diamkan: tombol cukup disembunyikan bila gagal */ })
    return () => { aktif = false }
  }, [])

  if (!nomor) return null

  const href = `https://wa.me/${nomor}${pesan ? `?text=${encodeURIComponent(pesan)}` : ''}`

  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label="Hubungi kami via WhatsApp"
      title="Hubungi kami via WhatsApp"
      className="fixed bottom-5 right-5 z-50 group"
    >
      {/* Cincin berdenyut */}
      <span className="absolute inset-0 rounded-full bg-[#25D366] opacity-75 animate-ping" aria-hidden="true" />

      {/* Tombol */}
      <span className="relative flex items-center justify-center w-14 h-14 rounded-full bg-[#25D366] text-white shadow-lg shadow-black/20 transition-transform duration-200 group-hover:scale-110 group-active:scale-95">
        <svg viewBox="0 0 24 24" className="w-8 h-8 fill-current" aria-hidden="true">
          <path d="M19.05 4.91A9.82 9.82 0 0 0 12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.45 1.32 4.95L2 22l5.25-1.38a9.9 9.9 0 0 0 4.79 1.22h.01c5.46 0 9.9-4.45 9.9-9.91 0-2.65-1.03-5.14-2.9-7.02ZM12.05 20.15h-.01a8.2 8.2 0 0 1-4.19-1.15l-.3-.18-3.12.82.83-3.04-.2-.31a8.22 8.22 0 0 1-1.26-4.38c0-4.54 3.7-8.24 8.25-8.24a8.2 8.2 0 0 1 5.83 2.42 8.2 8.2 0 0 1 2.41 5.83c0 4.54-3.7 8.23-8.24 8.23Zm4.52-6.16c-.25-.12-1.47-.72-1.69-.81-.23-.08-.39-.12-.56.12-.17.25-.64.81-.79.98-.14.17-.29.19-.54.06-.25-.12-1.05-.39-1.99-1.23-.74-.66-1.23-1.47-1.38-1.72-.14-.25-.02-.38.11-.5.11-.11.25-.29.37-.43.12-.14.17-.25.25-.41.08-.17.04-.31-.02-.43-.06-.12-.56-1.34-.76-1.84-.2-.48-.41-.42-.56-.43-.14-.01-.31-.01-.48-.01a.92.92 0 0 0-.66.31c-.23.25-.87.85-.87 2.07 0 1.22.89 2.4 1.01 2.56.12.17 1.75 2.67 4.23 3.74.59.26 1.05.41 1.41.52.59.19 1.13.16 1.56.1.48-.07 1.47-.6 1.67-1.18.21-.58.21-1.07.14-1.18-.06-.11-.22-.17-.47-.29Z" />
        </svg>
      </span>
    </a>
  )
}
