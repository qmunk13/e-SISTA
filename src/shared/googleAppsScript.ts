export function generateGoogleAppsScript(spreadsheetId: string): string {
  const safeId = spreadsheetId.replace(/'/g, "\\'");
  return `/**
 * GOOGLE APPS SCRIPT — MODUL SISTA E-VOTING & PENILAIAN NON-AKADEMIK
 * Rombongan Belajar Karang Taruna Kecamatan Tambora (Paket A, Paket B, Paket C)
 *
 * CARA PAKAI:
 * 1. Buka Google Spreadsheet Anda -> menu Ekstensi (Extensions) -> Apps Script.
 * 2. Hapus kode lama, tempel seluruh skrip ini, lalu Simpan (Ctrl+S).
 * 3. Pilih fungsi "setupSheetDanHeaderSISTA" di toolbar atas -> klik Jalankan (Run).
 *    Skrip ini akan otomatis membuat / melengkapi tab & header baris 1 yang dibutuhkan.
 * 4. (Opsional) Jika ingin dipakai sebagai Web App API, klik Terapkan (Deploy) -> Deployment baru -> Aplikasi Web.
 */

var SPREADSHEET_ID = '${safeId}';

function onOpen() {
  SpreadsheetApp.getUi()
    .createMenu('SISTA E-Voting')
    .addItem('Buat / Perbaiki Sheet & Header', 'setupSheetDanHeaderSISTA')
    .addToUi();
}

function getTargetSpreadsheet_() {
  try {
    var active = SpreadsheetApp.getActiveSpreadsheet();
    if (active) return active;
  } catch (e) {}
  return SpreadsheetApp.openById(SPREADSHEET_ID);
}

function setupSheetDanHeaderSISTA() {
  var ss = getTargetSpreadsheet_();

  var specs = [
    {
      name: 'SISWA',
      headers: [
        'NoPDKT', 'NISN', 'NamaLengkap', 'JenisKelamin',
        'KelasSaatIni', 'Status', 'KelompokBelajar', 'Kelurahan', 'PasFoto'
      ]
    },
    {
      name: 'GURU',
      headers: ['GuruID', 'Nama', 'Jabatan', 'WaliKelas', 'Status', 'Foto']
    },
    {
      name: 'KELAS',
      headers: ['KelasID', 'NamaKelas', 'Tingkat', 'NamaWaliKelas', 'TahunAjaran', 'Status']
    },
    {
      name: 'E_VOTING',
      headers: [
        'VotingID', 'NoKandidat', 'NamaKetua', 'NamaWakil',
        'Visi', 'Misi', 'FotoKandidatUrl', 'TotalSuara', 'Persentase',
        'Status', 'TahunPeriode', 'CreatedAt', 'UpdatedAt'
      ]
    },
    {
      name: 'Kandidat',
      headers: ['id', 'nama', 'deskripsi', 'foto']
    },
    {
      name: 'HASIL_VOTING_SISTA',
      headers: [
        'VoteID', 'Waktu', 'AgendaID', 'JudulAgenda', 'JenisAgenda',
        'PemilihNama', 'Kelas', 'SiswaID', 'PilihanLabel', 'Sikap', 'Alasan'
      ]
    },
    {
      name: 'Penilaian_Non_Dapodik',
      headers: (function () {
        var cols = ['Timestamp', 'Penilai', 'Kelas', 'NamaSiswa', 'TotalSkor'];
        for (var i = 1; i <= 30; i++) cols.push('Q' + i);
        cols.push('CatatanPembinaan', 'SiswaID', 'RataRata', 'PredikatAngka', 'PredikatLabel');
        return cols;
      })()
    }
  ];

  specs.forEach(function (spec) {
    var sheet = ss.getSheetByName(spec.name);
    if (!sheet) {
      sheet = ss.insertSheet(spec.name);
    }

    var lastCol = sheet.getLastColumn();
    var existingHeaders = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0] : [];
    var isEmptyRow1 = existingHeaders.every(function (v) { return String(v).trim() === ''; });

    if (isEmptyRow1) {
      var headerRange = sheet.getRange(1, 1, 1, spec.headers.length);
      headerRange.setValues([spec.headers]);
      headerRange.setFontWeight('bold');
      headerRange.setBackground('#0F766E');
      headerRange.setFontColor('#FFFFFF');
      sheet.setFrozenRows(1);
    }
  });

  // Isi contoh baris kelas angka polos (4..12) jika tab KELAS masih kosong
  var kelasSheet = ss.getSheetByName('KELAS');
  if (kelasSheet && kelasSheet.getLastRow() <= 1) {
    var defaultClasses = [
      ['A4', '4', 'Paket A Kelas 4', '-', '2026/2027', 'AKTIF'],
      ['A5', '5', 'Paket A Kelas 5', '-', '2026/2027', 'AKTIF'],
      ['A6', '6', 'Paket A Kelas 6', '-', '2026/2027', 'AKTIF'],
      ['B7', '7', 'Paket B Kelas 7', '-', '2026/2027', 'AKTIF'],
      ['B8', '8', 'Paket B Kelas 8', '-', '2026/2027', 'AKTIF'],
      ['B9', '9', 'Paket B Kelas 9', '-', '2026/2027', 'AKTIF'],
      ['C10', '10', 'Paket C Kelas 10', '-', '2026/2027', 'AKTIF'],
      ['C11', '11', 'Paket C Kelas 11', '-', '2026/2027', 'AKTIF'],
      ['C12', '12', 'Paket C Kelas 12', '-', '2026/2027', 'AKTIF']
    ];
    kelasSheet.getRange(2, 1, defaultClasses.length, 6).setValues(defaultClasses);
  }

  SpreadsheetApp.flush();
}

function doGet(e) {
  var action = (e && e.parameter && e.parameter.action) ? e.parameter.action : 'status';
  var ss = getTargetSpreadsheet_();

  if (action === 'status') {
    return jsonResponse_({
      ok: true,
      spreadsheetName: ss.getName(),
      sheets: ss.getSheets().map(function (s) { return s.getName(); })
    });
  }

  return jsonResponse_({ ok: true, action: action });
}

function doPost(e) {
  try {
    var payload = JSON.parse(e.postData.contents || '{}');
    var ss = getTargetSpreadsheet_();

    if (payload.type === 'vote') {
      var voteSheet = ss.getSheetByName('HASIL_VOTING_SISTA');
      if (!voteSheet) {
        setupSheetDanHeaderSISTA();
        voteSheet = ss.getSheetByName('HASIL_VOTING_SISTA');
      }
      voteSheet.appendRow([
        payload.id || ('VOTE-' + Date.now()),
        new Date().toISOString(),
        payload.agendaId || '',
        payload.agendaJudul || '',
        payload.jenis || '',
        payload.pemilihNama || '',
        payload.kelas || '',
        payload.siswaId || '',
        payload.optionLabel || '',
        payload.sikap || '',
        payload.alasan || ''
      ]);
      return jsonResponse_({ ok: true, saved: 'vote' });
    }

    if (payload.type === 'assessment') {
      var assessSheet = ss.getSheetByName('Penilaian_Non_Dapodik');
      if (!assessSheet) {
        setupSheetDanHeaderSISTA();
        assessSheet = ss.getSheetByName('Penilaian_Non_Dapodik');
      }
      var row = [
        Utilities.formatDate(new Date(), 'Asia/Jakarta', 'yyyy-MM-dd HH:mm:ss') + ' WIB',
        payload.penilaiNama || '',
        payload.kelas || '',
        payload.siswaNama || '',
        payload.nilaiRataRata || 0
      ];
      var scores = payload.scores || {};
      for (var i = 1; i <= 30; i++) {
        row.push(scores[String(i)] !== undefined ? scores[String(i)] : '');
      }
      row.push(
        payload.catatanPembinaan || '',
        payload.siswaId || '',
        payload.nilaiRataRata || 0,
        payload.nilaiPredikatAngka || 0,
        payload.predikatLabel || ''
      );
      assessSheet.appendRow(row);
      return jsonResponse_({ ok: true, saved: 'assessment' });
    }

    return jsonResponse_({ ok: false, error: 'Tipe payload tidak dikenal.' });
  } catch (err) {
    return jsonResponse_({ ok: false, error: String(err) });
  }
}

function jsonResponse_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
`;
}
