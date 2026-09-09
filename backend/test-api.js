const axios = require('axios');

async function testConnection() {
  console.log('Testing Frontend -> Backend API connection...');
  try {
    const res = await axios.post('http://localhost:5000/api/analytics/query', {
      question: "Show monthly sales for the last 12 months"
    });
    console.log('SUCCESS!');
    console.log('Response Status:', res.status);
    console.log('Metrics:', res.data.metrics);
    console.log('Visualization Title:', res.data.visualization?.title);
  } catch (err) {
    console.error('FAILED!', err.response?.data || err.message);
  }
}

testConnection();
