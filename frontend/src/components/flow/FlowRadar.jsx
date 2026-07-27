/**
 * FlowRadar — 9-dimensional flow radar chart using chart.js
 */
import { memo, useMemo } from 'react'
import { Radar } from 'react-chartjs-2'
import {
  Chart as ChartJS,
  RadialLinearScale,
  PointElement,
  LineElement,
  Filler,
  Tooltip,
  Legend,
} from 'chart.js'
import { FLOW_DIMENSIONS } from '../../utils/flowScorer.js'

ChartJS.register(RadialLinearScale, PointElement, LineElement, Filler, Tooltip, Legend)

function FlowRadar({ session }) {
  const chartData = useMemo(() => {
    const labels = FLOW_DIMENSIONS.map(d => d.label)
    const data = FLOW_DIMENSIONS.map(d => session?.[d.key] || 0)

    return {
      labels,
      datasets: [
        {
          label: '心流指标',
          data,
          backgroundColor: 'rgba(99, 102, 241, 0.2)',
          borderColor: 'rgba(99, 102, 241, 0.8)',
          borderWidth: 2,
          pointBackgroundColor: 'rgba(99, 102, 241, 1)',
          pointBorderColor: '#fff',
          pointHoverBackgroundColor: '#fff',
          pointHoverBorderColor: 'rgba(99, 102, 241, 1)',
        },
      ],
    }
  }, [session])

  const options = useMemo(() => ({
    scales: {
      r: {
        beginAtZero: true,
        max: 10,
        min: 0,
        ticks: {
          stepSize: 2,
          display: false,
        },
        pointLabels: {
          font: { size: 10 },
        },
        grid: {
          color: 'rgba(0,0,0,0.06)',
        },
      },
    },
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx) => `${ctx.raw}/10`,
        },
      },
    },
    maintainAspectRatio: true,
  }), [])

  return (
    <div className="w-full max-w-sm mx-auto">
      <Radar data={chartData} options={options} />
    </div>
  )
}

export default memo(FlowRadar)
