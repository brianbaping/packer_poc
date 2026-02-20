/**
 * StaffingCalculator — Simple throughput estimator.
 */

export default function StaffingCalculator({
  dailyItems,
  setDailyItems,
  workHours,
  setWorkHours,
  defaultRate,
  setDefaultRate,
  staffingResults,
  onCalculate,
  onSaveRate,
}) {
  return (
    <div style={{ padding: 16, border: '1px solid #e2e8f0', borderRadius: 8 }}>
      <h3 style={{ marginTop: 0 }}>Staffing Calculator</h3>

      <div style={{ display: 'flex', gap: 12, marginBottom: 12, flexWrap: 'wrap' }}>
        <div>
          <label style={{ display: 'block', fontSize: 12 }}>Daily Items Target</label>
          <input
            type="number"
            value={dailyItems}
            onChange={(e) => setDailyItems(e.target.value)}
            placeholder="e.g. 5000"
            style={{ padding: 6, width: 120 }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12 }}>Work Hours</label>
          <input
            type="number"
            value={workHours}
            onChange={(e) => setWorkHours(e.target.value)}
            placeholder="8"
            style={{ padding: 6, width: 80 }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 12 }}>Default Rate (items/min)</label>
          <input
            type="number"
            step="0.01"
            value={defaultRate}
            onChange={(e) => setDefaultRate(e.target.value)}
            style={{ padding: 6, width: 100 }}
          />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
        <button onClick={onCalculate} style={{ padding: '6px 12px', cursor: 'pointer' }}>
          Calculate
        </button>
        <button onClick={onSaveRate} style={{ padding: '6px 12px', cursor: 'pointer' }}>
          Save Current Average Rate
        </button>
      </div>

      {staffingResults && (
        <div style={{ padding: 8, backgroundColor: '#f7fafc', borderRadius: 4, fontSize: 13 }}>
          {staffingResults.error ? (
            <p style={{ color: '#c53030' }}>{staffingResults.error}</p>
          ) : (
            <>
              <p>
                <strong>Active Packers:</strong> {staffingResults.totalPackers}
              </p>
              <p>
                <strong>Total Capacity:</strong> {Math.round(staffingResults.totalCapacity)}{' '}
                items/day
              </p>
              <p>
                <strong>Average Rate:</strong> {staffingResults.avgItemsPerMin?.toFixed(2)}{' '}
                items/min
              </p>
              <p
                style={{
                  color: staffingResults.canComplete ? '#2f855a' : '#c53030',
                  fontWeight: 'bold',
                }}
              >
                {staffingResults.canComplete
                  ? 'Target is achievable with current staff'
                  : `Shortfall: ${Math.round(staffingResults.shortfall)} items`}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}
