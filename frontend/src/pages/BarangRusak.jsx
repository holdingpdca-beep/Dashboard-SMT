import { useState, useEffect } from 'react'
import { AlertTriangle, Search, RefreshCw, Eye, ChevronLeft, ChevronRight, RotateCcw, Package } from 'lucide-react'
import api from '../utils/api'
import toast from 'react-hot-toast'
import Modal from '../components/UI/Modal'
import { useAuth } from '../contexts/AuthContext'
import { formatRupiah, formatDate, GRADE_COLORS } from '../utils/format'

export default function BarangRusak() {
  const { canSeeCogs, canDelete } = useAuth()
  const [items, setItems] = useState([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 50, totalPages: 1 })
  const [viewItem, setViewItem] = useState(null)
  const [pulihItem, setPulihItem] = useState(null)
  const [pulihLoading, setPulihLoading] = useState(false)

  const fetchRusak = async (page = 1) => {
    setLoading(true)
    try {
      const params = { page, limit: 50 }
      if (search) params.search = search
      const { data } = await api.get('/items/rusak', { params })
      setItems(data.data)
      setPagination(data.pagination)
    } catch {
      toast.error('Gagal memuat data barang rusak')
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => { fetchRusak(1) }, [])

  const handleSearch = (e) => {
    e.preventDefault()
    fetchRusak(1)
  }

  // Pulihkan barang rusak → kembali ke Data Elektronik
  const handlePulihkan = async () => {
    if (!pulihItem) return
    setPulihLoading(true)
    try {
      await api.post(`/items/${pulihItem.id}/pulihkan`)
      toast.success('Barang dikembalikan ke Data Elektronik')
      setPulihItem(null)
      setViewItem(null)
      fetchRusak(pagination.page)
    } catch (e) {
      toast.error(e.response?.data?.message || 'Gagal memulihkan barang')
    } finally {
      setPulihLoading(false)
    }
  }

  const colCount = canSeeCogs() ? 11 : 10

  return (
    <div className="space-y-4">
      {/* Header info */}
      <div className="card flex items-center gap-4">
        <div className="w-12 h-12 rounded-xl bg-red-100 dark:bg-red-900/30 flex items-center justify-center flex-shrink-0">
          <AlertTriangle className="w-6 h-6 text-red-600 dark:text-red-400" />
        </div>
        <div>
          <p className="text-sm text-brown-500 dark:text-brown-400">Total Barang Rusak</p>
          <p className="text-3xl font-bold text-brown-900 dark:text-gold-100">{pagination.total}</p>
          <p className="text-xs text-brown-400 mt-0.5">tidak tampil di Data Elektronik &amp; katalog</p>
        </div>
      </div>

      {/* Toolbar */}
      <div className="card p-4">
        <div className="flex flex-wrap gap-3 items-center">
          <form onSubmit={handleSearch} className="flex-1 min-w-48">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-brown-400" />
              <input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari SBG, jenis, nama barang, keterangan..."
                className="input-field pl-9"
              />
            </div>
          </form>
          <button type="button" onClick={handleSearch} className="btn-primary text-sm">Cari</button>
          <button onClick={() => fetchRusak(pagination.page)} className="btn-outline p-2.5">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="card p-0 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full sticky-table freeze-col">
            <thead>
              <tr>
                <th className="table-header w-12">No</th>
                <th className="table-header">Tanggal Rusak</th>
                <th className="table-header">Vendor</th>
                <th className="table-header">Nomor SBG</th>
                <th className="table-header">Jenis Barang</th>
                <th className="table-header">Grade</th>
                <th className="table-header">Nama Barang</th>
                <th className="table-header">Keterangan Rusak</th>
                {canSeeCogs() && <th className="table-header text-right">COGS</th>}
                <th className="table-header text-right">HARGA SMT</th>
                <th className="table-header text-center">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={colCount} className="text-center py-12 text-brown-400">
                    <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2" /> Memuat data...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="text-center py-12 text-brown-400">
                    <AlertTriangle className="w-10 h-10 mx-auto mb-2 opacity-40" />
                    Tidak ada barang rusak
                  </td>
                </tr>
              ) : items.map((item, idx) => (
                <tr key={item.id} className="hover:bg-red-50/40 dark:hover:bg-red-900/10 transition-colors">
                  <td className="table-cell text-center text-brown-400">{(pagination.page - 1) * 50 + idx + 1}</td>
                  <td className="table-cell whitespace-nowrap">{formatDate(item.tanggalRusak)}</td>
                  <td className="table-cell">{item.vendor || '-'}</td>
                  <td className="table-cell font-mono font-medium text-brown-800 dark:text-gold-300">{item.nomorSbg}</td>
                  <td className="table-cell">{item.jenisBarang}</td>
                  <td className="table-cell"><span className={GRADE_COLORS[item.grade]}>{item.grade}</span></td>
                  <td className="table-cell max-w-48 truncate" title={item.detailBarang}>{item.detailBarang}</td>
                  <td className="table-cell max-w-48 truncate text-red-600 dark:text-red-400" title={item.keteranganRusak}>{item.keteranganRusak || '-'}</td>
                  {canSeeCogs() && <td className="table-cell text-right font-mono">{formatRupiah(item.cogs)}</td>}
                  <td className="table-cell text-right font-mono font-semibold text-gold-700 dark:text-gold-300">{formatRupiah(item.hargaSmt)}</td>
                  <td className="table-cell">
                    <div className="flex items-center justify-center gap-1">
                      <button onClick={() => setViewItem(item)} className="p-1.5 rounded-lg text-brown-400 hover:text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 transition-colors" title="Detail">
                        <Eye className="w-4 h-4" />
                      </button>
                      {canDelete() && (
                        <button onClick={() => setPulihItem(item)} className="p-1.5 rounded-lg text-brown-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-900/20 transition-colors" title="Pulihkan ke Data Elektronik">
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="flex items-center justify-between px-4 py-3 border-t border-brown-100 dark:border-brown-800">
          <p className="text-sm text-brown-500 dark:text-brown-400">
            Menampilkan {items.length} dari {pagination.total} data
          </p>
          <div className="flex items-center gap-2">
            <button
              onClick={() => fetchRusak(pagination.page - 1)}
              disabled={pagination.page <= 1}
              className="p-1.5 rounded-lg border border-brown-200 dark:border-brown-700 disabled:opacity-40 hover:bg-brown-50 dark:hover:bg-brown-800 transition-colors"
            >
              <ChevronLeft className="w-4 h-4 text-brown-500 dark:text-brown-400" />
            </button>
            <span className="text-sm text-brown-600 dark:text-brown-400 px-2">
              {pagination.page} / {pagination.totalPages}
            </span>
            <button
              onClick={() => fetchRusak(pagination.page + 1)}
              disabled={pagination.page >= pagination.totalPages}
              className="p-1.5 rounded-lg border border-brown-200 dark:border-brown-700 disabled:opacity-40 hover:bg-brown-50 dark:hover:bg-brown-800 transition-colors"
            >
              <ChevronRight className="w-4 h-4 text-brown-500 dark:text-brown-400" />
            </button>
          </div>
        </div>
      </div>

      {/* Modal Detail */}
      <Modal
        isOpen={!!viewItem}
        onClose={() => setViewItem(null)}
        title={`Detail Barang Rusak — ${viewItem?.nomorSbg || ''}`}
        size="md"
      >
        {viewItem && (
          <div className="space-y-4">
            <dl className="space-y-0">
              {[
                ['Nomor SBG', viewItem.nomorSbg],
                ['Tanggal Rusak', formatDate(viewItem.tanggalRusak)],
                ['Tanggal Serah Terima', formatDate(viewItem.tanggalLelang)],
                ['Vendor', viewItem.vendor || '-'],
                ['Jenis Barang', viewItem.jenisBarang],
                ['Grade', viewItem.grade],
                ['Nama Barang', viewItem.detailBarang],
                ['Keterangan', viewItem.keterangan || '-'],
                ['Keterangan Rusak', viewItem.keteranganRusak || '-'],
                ...(canSeeCogs() ? [['COGS', formatRupiah(viewItem.cogs)]] : []),
                ['HJ MIN (+17%)', formatRupiah(viewItem.hjMin)],
                ['HJ MAX (+24%)', formatRupiah(viewItem.hjMax)],
                ['HARGA SMT', formatRupiah(viewItem.hargaSmt)],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between py-2 border-b border-brown-50 dark:border-brown-800">
                  <dt className="text-sm text-brown-500 dark:text-brown-400">{k}</dt>
                  <dd className={`text-sm font-medium text-right ${k === 'Keterangan Rusak' ? 'text-red-600 dark:text-red-400' : 'text-brown-800 dark:text-gold-200'}`}>{v}</dd>
                </div>
              ))}
            </dl>

            {canDelete() && (
              <button onClick={() => setPulihItem(viewItem)} className="btn-primary w-full flex items-center justify-center gap-2 bg-emerald-600 hover:bg-emerald-700 border-emerald-600">
                <RotateCcw className="w-4 h-4" /> Pulihkan ke Data Elektronik
              </button>
            )}
          </div>
        )}
      </Modal>

      {/* Modal Konfirmasi Pulihkan */}
      <Modal
        isOpen={!!pulihItem}
        onClose={() => { if (!pulihLoading) setPulihItem(null) }}
        title="Pulihkan Barang"
        size="sm"
        footer={
          <>
            <button onClick={() => setPulihItem(null)} disabled={pulihLoading} className="btn-outline">Kembali</button>
            <button onClick={handlePulihkan} disabled={pulihLoading} className="btn-primary flex items-center gap-2 bg-emerald-600 hover:bg-emerald-700 border-emerald-600">
              <RotateCcw className="w-4 h-4" /> {pulihLoading ? 'Memproses...' : 'Pulihkan'}
            </button>
          </>
        }
      >
        {pulihItem && (
          <div className="space-y-3">
            <div className="flex items-center gap-3 rounded-lg bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-800 p-3">
              <Package className="w-5 h-5 text-emerald-600 dark:text-emerald-400 flex-shrink-0" />
              <p className="text-sm text-brown-700 dark:text-brown-300">
                Barang <strong>{pulihItem.nomorSbg}</strong> ({pulihItem.detailBarang}) akan dikembalikan ke
                <strong> Data Elektronik</strong> dan dapat dijual kembali.
              </p>
            </div>
            <p className="text-xs text-brown-400">Tindakan ini tercatat di audit log.</p>
          </div>
        )}
      </Modal>
    </div>
  )
}
