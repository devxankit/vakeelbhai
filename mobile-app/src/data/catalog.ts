import { ImageSourcePropType } from 'react-native';

/**
 * App constants: category artwork and colours, form options (districts, states,
 * vehicle types), document steps and help text. Everything that changes (names,
 * prices, rates, people, money) comes from the API.
 */

export type CategoryKey = 'criminal' | 'civil' | 'matrimonial' | 'accident' | 'consumer' | 'notary' | 'other';

export type Category = {
  key: CategoryKey;
  name: string;
  short: string;
  covers: string;
  image: ImageSourcePropType;
  /** GST charged on the client's fee for this category (admin setting). */
  gstOnService: boolean;
};

export const CATEGORIES: Category[] = [
  {
    key: 'criminal',
    name: 'Criminal lawyer',
    short: 'Criminal',
    covers: 'Bail, FIR, cheque bounce, police complaints and trials',
    image: require('../assets/images/cat3d-criminal.png'),
    gstOnService: true,
  },
  {
    key: 'civil',
    name: 'Civil lawyer',
    short: 'Civil & property',
    covers: 'Property, rent, recovery, contracts and injunctions',
    image: require('../assets/images/cat3d-civil.png'),
    gstOnService: true,
  },
  {
    key: 'matrimonial',
    name: 'Matrimonial lawyer',
    short: 'Matrimonial',
    covers: 'Divorce, maintenance, child custody and domestic violence',
    image: require('../assets/images/cat3d-matrimonial.png'),
    gstOnService: true,
  },
  {
    key: 'accident',
    name: 'Accident case',
    short: 'Accident claims',
    covers: 'MACT claims, insurance disputes and compensation',
    image: require('../assets/images/cat3d-accident.png'),
    gstOnService: true,
  },
  {
    key: 'consumer',
    name: 'Consumer court',
    short: 'Consumer court',
    covers: 'Defective products, builder delays, refunds and services',
    image: require('../assets/images/cat3d-consumer.png'),
    gstOnService: true,
  },
  {
    key: 'notary',
    name: 'Notary services',
    short: 'Notary',
    covers: 'Affidavits, agreements and attestation',
    image: require('../assets/images/cat3d-notary.png'),
    gstOnService: false,
  },
  {
    key: 'other',
    name: 'Other legal services',
    short: 'Other services',
    covers: 'Not sure which one? Describe it and our team will route it',
    image: require('../assets/images/cat3d-other.png'),
    gstOnService: true,
  },
];

/** The look of a category (artwork, colours) with its live name from the admin (GET /api/meta). */
export function categoryOf(k: string, meta?: { categories: { key: string; name: string; short: string; covers: string; gstOnService?: boolean }[] } | null): Category {
  const local = CATEGORIES.find(c => c.key === k) ?? CATEGORIES[6];
  const live = meta?.categories.find(c => c.key === k);
  return live ? { ...local, key: k as CategoryKey, name: live.name, short: live.short || live.name, covers: live.covers, gstOnService: live.gstOnService ?? local.gstOnService } : local;
}

/** A picker's options, always including the value already saved. */
export const withValue = (list: string[], v: string) => (!v || list.includes(v) ? list : [v, ...list]);

/** Only used until GET /api/meta has loaded: the admin edits the real lists in Settings. */
const LAUNCH_STATES = ['Madhya Pradesh', 'Maharashtra', 'Delhi', 'Rajasthan', 'Uttar Pradesh', 'Gujarat', 'West Bengal', 'Karnataka', 'Telangana', 'Tamil Nadu'];
const LAUNCH_DISTRICTS = [
  'Indore', 'Bhopal', 'Ujjain', 'Gwalior', 'Jabalpur', 'Dewas', 'Sagar', 'Ratlam',
  'Mumbai', 'Pune', 'Delhi', 'Jaipur', 'Lucknow', 'Ahmedabad', 'Kolkata', 'Bengaluru', 'Hyderabad', 'Chennai',
];

export const STATE_DISTRICTS: Record<string, string[]> = {
  'Madhya Pradesh': [
    'Indore', 'Bhopal', 'Ujjain', 'Gwalior', 'Jabalpur', 'Dewas', 'Sagar', 'Ratlam',
    'Rewa', 'Satna', 'Agar Malwa', 'Alirajpur', 'Anuppur', 'Ashoknagar', 'Balaghat',
    'Barwani', 'Betul', 'Bhind', 'Burhanpur', 'Chhatarpur', 'Chhindwara', 'Damoh',
    'Datia', 'Dhar', 'Dindori', 'Guna', 'Harda', 'Jhabua', 'Katni', 'Khandwa',
    'Khargone', 'Maihar', 'Mandla', 'Mandsaur', 'Mauganj', 'Morena', 'Narmadapuram',
    'Narsinghpur', 'Neemuch', 'Niwari', 'Pandhurna', 'Panna', 'Pithampur', 'Raisen',
    'Rajgarh', 'Sehore', 'Seoni', 'Shahdol', 'Shajapur', 'Sheopur', 'Shivpuri',
    'Sidhi', 'Singrauli', 'Tikamgarh', 'Umaria', 'Vidisha',
  ],
  Maharashtra: [
    'Mumbai', 'Pune', 'Nagpur', 'Nashik', 'Thane', 'Navi Mumbai', 'Aurangabad',
    'Chhatrapati Sambhajinagar', 'Solapur', 'Kolhapur', 'Ahilyanagar', 'Akola',
    'Amravati', 'Beed', 'Bhandara', 'Buldhana', 'Chandrapur', 'Dhule', 'Gadchiroli',
    'Gondia', 'Hingoli', 'Jalgaon', 'Jalna', 'Kalyan', 'Latur', 'Mumbai Suburban',
    'Nanded', 'Nandurbar', 'Osmanabad', 'Palghar', 'Parbhani', 'Raigad', 'Ratnagiri',
    'Sangli', 'Satara', 'Sindhudurg', 'Vasai-Virar', 'Wardha', 'Washim', 'Yavatmal',
  ],
  Delhi: [
    'Delhi', 'New Delhi', 'Central Delhi', 'East Delhi', 'North Delhi',
    'North East Delhi', 'North West Delhi', 'Shahdara', 'South Delhi',
    'South East Delhi', 'South West Delhi', 'West Delhi',
  ],
  Rajasthan: [
    'Jaipur', 'Jodhpur', 'Udaipur', 'Kota', 'Ajmer', 'Bikaner', 'Alwar',
    'Anupgarh', 'Balotra', 'Banswara', 'Baran', 'Barmer', 'Beawar', 'Bharatpur',
    'Bhilwara', 'Bundi', 'Chittorgarh', 'Churu', 'Dausa', 'Deeg', 'Dholpur',
    'Didwana-Kuchaman', 'Dudu', 'Dungarpur', 'Gangapur City', 'Hanumangarh',
    'Jaisalmer', 'Jalore', 'Jhalawar', 'Jhunjhunu', 'Karauli', 'Kekri',
    'Khairthal-Tijara', 'Kotputli-Behror', 'Nagaur', 'Neem Ka Thana', 'Pali',
    'Phalodi', 'Pratapgarh (RJ)', 'Rajsamand', 'Salumbar', 'Sanchore',
    'Sawai Madhopur', 'Shahpura (RJ)', 'Sikar', 'Sirohi', 'Sri Ganganagar', 'Tonk',
  ],
  'Uttar Pradesh': [
    'Lucknow', 'Noida', 'Ghaziabad', 'Kanpur', 'Agra', 'Varanasi', 'Prayagraj',
    'Meerut', 'Aligarh', 'Ambedkar Nagar', 'Amethi', 'Amroha', 'Auraiya', 'Ayodhya',
    'Azamgarh', 'Baghpat', 'Bahraich', 'Ballia', 'Balrampur (UP)', 'Banda (UP)',
    'Barabanki', 'Bareilly', 'Basti', 'Bhadohi', 'Bijnor', 'Budaun', 'Bulandshahr',
    'Chandauli', 'Chitrakoot', 'Deoria', 'Etah', 'Etawah', 'Farrukhabad', 'Fatehpur',
    'Firozabad', 'Gautam Buddha Nagar', 'Ghazipur', 'Gonda', 'Gorakhpur', 'Hamirpur',
    'Hapur', 'Hardoi', 'Hathras', 'Jalaun', 'Jaunpur', 'Jhansi', 'Kannauj',
    'Kanpur Dehat', 'Kasganj', 'Kaushambi', 'Kushinagar', 'Lakhimpur Kheri',
    'Lalitpur', 'Maharajganj', 'Mahoba', 'Mainpuri', 'Mathura', 'Mau', 'Mirzapur',
    'Moradabad', 'Muzaffarnagar', 'Pilibhit', 'Pratapgarh', 'Raebareli', 'Rampur',
    'Saharanpur', 'Sambhal', 'Sant Kabir Nagar', 'Shahjahanpur', 'Shamli', 'Shravasti',
    'Siddharthnagar', 'Sitapur', 'Sonbhadra', 'Sultanpur', 'Unnao',
  ],
  Gujarat: [
    'Ahmedabad', 'Surat', 'Vadodara', 'Rajkot', 'Gandhinagar', 'Bhavnagar',
    'Jamnagar', 'Amreli', 'Anand', 'Aravalli', 'Banaskantha', 'Bharuch', 'Botad',
    'Chhota Udaipur', 'Dahod', 'Dang', 'Devbhoomi Dwarka', 'Gir Somnath', 'Junagadh',
    'Kheda', 'Kutch', 'Mahisagar', 'Mehsana', 'Morbi', 'Narmada', 'Navsari',
    'Panchmahal', 'Patan', 'Porbandar', 'Sabarkantha', 'Surendranagar', 'Tapi',
    'Valsad', 'Vapi',
  ],
  'West Bengal': [
    'Kolkata', 'Howrah', 'Siliguri', 'Durgapur', 'Asansol', 'Darjeeling',
    'Alipurduar', 'Bankura', 'Birbhum', 'Cooch Behar', 'Dakshin Dinajpur',
    'Hooghly', 'Jalpaiguri', 'Jhargram', 'Kalimpong', 'Malda', 'Murshidabad',
    'Nadia', 'North 24 Parganas', 'Paschim Bardhaman', 'Paschim Medinipur',
    'Purba Bardhaman', 'Purba Medinipur', 'Purulia', 'South 24 Parganas',
    'Uttar Dinajpur',
  ],
  Karnataka: [
    'Bengaluru', 'Mysuru', 'Mangaluru', 'Hubballi', 'Belagavi', 'Kalaburagi',
    'Bagalkot', 'Ballari', 'Bengaluru Rural', 'Bidar', 'Chamarajanagar',
    'Chikkaballapura', 'Chikkamagaluru', 'Chitradurga', 'Dakshina Kannada',
    'Davanagere', 'Dharwad', 'Gadag', 'Hassan', 'Haveri', 'Kodagu', 'Kolar',
    'Koppal', 'Mandya', 'Raichur', 'Ramanagara', 'Shivamogga', 'Tumakuru',
    'Udupi', 'Uttara Kannada', 'Vijayanagara', 'Vijayapura', 'Yadgir',
  ],
  Telangana: [
    'Hyderabad', 'Warangal', 'Nizamabad', 'Karimnagar', 'Khammam', 'Adilabad',
    'Bhadradri Kothagudem', 'Hanumakonda', 'Jagtial', 'Jangaon',
    'Jayashankar Bhupalpally', 'Jogulamba Gadwal', 'Kamareddy', 'Komaram Bheem',
    'Mahabubabad', 'Mahabubnagar', 'Mancherial', 'Medak', 'Medchal-Malkajgiri',
    'Mulugu', 'Nagarkurnool', 'Nalgonda', 'Narayanpet', 'Nirmal', 'Peddapalli',
    'Rajanna Sircilla', 'Rangareddy', 'Sangareddy', 'Siddipet', 'Suryapet',
    'Vikarabad', 'Wanaparthy', 'Yadadri Bhuvanagiri',
  ],
  'Tamil Nadu': [
    'Chennai', 'Coimbatore', 'Madurai', 'Tiruchirappalli', 'Salem', 'Tirunelveli',
    'Ariyalur', 'Chengalpattu', 'Cuddalore', 'Dharmapuri', 'Dindigul', 'Erode',
    'Kallakurichi', 'Kanchipuram', 'Kanyakumari', 'Karur', 'Krishnagiri',
    'Mayiladuthurai', 'Nagapattinam', 'Namakkal', 'Nilgiris', 'Perambalur',
    'Pudukkottai', 'Ramanathapuram', 'Ranipet', 'Sivaganga', 'Tenkasi',
    'Thanjavur', 'Theni', 'Thoothukudi', 'Tirupathur', 'Tiruppur', 'Tiruvallur',
    'Tiruvannamalai', 'Tiruvarur', 'Vellore', 'Viluppuram', 'Virudhunagar',
  ],
  'Andaman and Nicobar Islands': ['Port Blair', 'Nicobar', 'North and Middle Andaman', 'South Andaman'],
  'Andhra Pradesh': [
    'Visakhapatnam', 'Vijayawada', 'Guntur', 'Tirupati', 'Kurnool', 'Rajahmundry',
    'Alluri Sitharama Raju', 'Anakapalli', 'Ananthapuramu', 'Annamayya', 'Bapatla',
    'Chittoor', 'Dr. B.R. Ambedkar Konaseema', 'East Godavari', 'Eluru', 'Kakinada',
    'Krishna', 'Nandyal', 'NTR', 'Palnadu', 'Parvathipuram Manyam', 'Prakasam',
    'Sri Potti Sriramulu Nellore', 'Sri Sathya Sai', 'Srikakulam', 'Vizianagaram',
    'West Godavari', 'YSR Kadapa',
  ],
  'Arunachal Pradesh': [
    'Itanagar', 'Anjaw', 'Changlang', 'Dibang Valley', 'East Kameng', 'East Siang',
    'Kamle', 'Kra Daadi', 'Kurung Kumey', 'Lepa Rada', 'Lohit', 'Longding',
    'Lower Dibang Valley', 'Lower Siang', 'Lower Subansiri', 'Namsai',
    'Pakke Kessang', 'Papum Pare', 'Shi Yomi', 'Siang', 'Tawang', 'Tirap',
    'Upper Siang', 'Upper Subansiri', 'West Kameng', 'West Siang',
  ],
  Assam: [
    'Guwahati', 'Dibrugarh', 'Silchar', 'Jorhat', 'Tezpur', 'Baksa', 'Barpeta',
    'Biswanath', 'Bongaigaon', 'Cachar', 'Charaideo', 'Chirang', 'Darrang',
    'Dhemaji', 'Dhubri', 'Dima Hasao', 'Goalpara', 'Golaghat', 'Hailakandi',
    'Hojai', 'Kamrup', 'Kamrup Metropolitan', 'Karbi Anglong', 'Karimganj',
    'Kokrajhar', 'Lakhimpur', 'Majuli', 'Morigaon', 'Nagaon', 'Nalbari',
    'Sivasagar', 'Sonitpur', 'South Salmara-Mankachar', 'Tamulpur', 'Tinsukia',
    'Udalguri', 'West Karbi Anglong',
  ],
  Bihar: [
    'Patna', 'Gaya', 'Bhagalpur', 'Muzaffarpur', 'Purnia', 'Araria', 'Arwal',
    'Aurangabad (Bihar)', 'Banka', 'Begusarai', 'Bhojpur', 'Buxar', 'Darbhanga',
    'East Champaran', 'Gopalganj', 'Jamui', 'Jehanabad', 'Kaimur', 'Katihar',
    'Khagaria', 'Kishanganj', 'Lakhisarai', 'Madhepura', 'Madhubani', 'Munger',
    'Nalanda', 'Nawada', 'Rohtas', 'Saharsa', 'Samastipur', 'Saran', 'Sheikhpura',
    'Sheohar', 'Sitamarhi', 'Siwan', 'Supaul', 'Vaishali', 'West Champaran',
  ],
  Chandigarh: ['Chandigarh'],
  Chhattisgarh: [
    'Raipur', 'Bilaspur', 'Durg', 'Bhilai', 'Korba', 'Balod', 'Baloda Bazar',
    'Balrampur', 'Bastar', 'Bemetara', 'Bijapur', 'Dantewada', 'Dhamtari',
    'Gariaband', 'Gaurela-Pendra-Marwahi', 'Janjgir-Champa', 'Jashpur', 'Kabirdham',
    'Kanker', 'Khairagarh-Chhuikhadan-Gandai', 'Kondagaon', 'Koriya', 'Mahasamund',
    'Manendragarh-Chirmiri-Bharatpur', 'Mohla-Manpur-Ambagarh Chowki', 'Mungeli',
    'Narayanpur', 'Raigarh', 'Rajnandgaon', 'Sakti', 'Sarangarh-Bilaigarh',
    'Sukma', 'Surajpur', 'Surguja',
  ],
  'Dadra and Nagar Haveli and Daman and Diu': ['Silvassa', 'Daman', 'Diu', 'Dadra and Nagar Haveli'],
  Goa: ['North Goa', 'South Goa', 'Panaji', 'Margao', 'Vasco da Gama', 'Mapusa', 'Ponda'],
  Haryana: [
    'Gurugram', 'Faridabad', 'Panipat', 'Ambala', 'Karnal', 'Hisar', 'Bhiwani',
    'Charkhi Dadri', 'Fatehabad', 'Jhajjar', 'Jind', 'Kaithal', 'Kurukshetra',
    'Mahendragarh', 'Nuh', 'Palwal', 'Panchkula', 'Rewari', 'Rohtak', 'Sirsa',
    'Sonipat', 'Yamunanagar',
  ],
  'Himachal Pradesh': [
    'Shimla', 'Dharamshala', 'Mandi', 'Solan', 'Kullu', 'Bilaspur (HP)',
    'Chamba', 'Hamirpur (HP)', 'Kangra', 'Kinnaur', 'Lahaul and Spiti',
    'Sirmaur', 'Una',
  ],
  'Jammu and Kashmir': [
    'Srinagar', 'Jammu', 'Anantnag', 'Bandipora', 'Baramulla', 'Budgam', 'Doda',
    'Ganderbal', 'Kathua', 'Kishtwar', 'Kulgam', 'Kupwara', 'Poonch', 'Pulwama',
    'Rajouri', 'Ramban', 'Reasi', 'Samba', 'Shopian', 'Udhampur',
  ],
  Jharkhand: [
    'Ranchi', 'Jamshedpur', 'Dhanbad', 'Bokaro', 'Hazaribagh', 'Chatra',
    'Deoghar', 'Dumka', 'East Singhbhum', 'Garhwa', 'Giridih', 'Godda', 'Gumla',
    'Jamtara', 'Khunti', 'Koderma', 'Latehar', 'Lohardaga', 'Pakur', 'Palamu',
    'Ramgarh', 'Sahibganj', 'Seraikela Kharsawan', 'Simdega', 'West Singhbhum',
  ],
  Kerala: [
    'Kochi', 'Thiruvananthapuram', 'Kozhikode', 'Thrissur', 'Kollam', 'Alappuzha',
    'Ernakulam', 'Idukki', 'Kannur', 'Kasaragod', 'Kottayam', 'Malappuram',
    'Palakkad', 'Pathanamthitta', 'Wayanad',
  ],
  Ladakh: ['Leh', 'Kargil'],
  Lakshadweep: ['Kavaratti', 'Agatti', 'Minicoy'],
  Manipur: [
    'Imphal West', 'Imphal East', 'Bishnupur', 'Chandel', 'Churachandpur',
    'Jiribam', 'Kakching', 'Kamjong', 'Kangpokpi', 'Noney', 'Pherzawl', 'Senapati',
    'Tamenglong', 'Tengnoupal', 'Thoubal', 'Ukhrul',
  ],
  Meghalaya: [
    'Shillong', 'East Garo Hills', 'East Jaintia Hills', 'East Khasi Hills',
    'Eastern West Khasi Hills', 'North Garo Hills', 'Ri Bhoi', 'South Garo Hills',
    'South West Garo Hills', 'South West Khasi Hills', 'West Garo Hills',
    'West Jaintia Hills', 'West Khasi Hills',
  ],
  Mizoram: [
    'Aizawl', 'Champhai', 'Hnahthial', 'Khawzawl', 'Kolasib', 'Lawngtlai',
    'Lunglei', 'Mamit', 'Saiha', 'Saitual', 'Serchhip',
  ],
  Nagaland: [
    'Kohima', 'Dimapur', 'Chumoukedima', 'Kiphire', 'Longleng', 'Mokokchung',
    'Mon', 'Niuland', 'Noklak', 'Peren', 'Phek', 'Shamator', 'Tseminyu',
    'Tuensang', 'Wokha', 'Zunheboto',
  ],
  Odisha: [
    'Bhubaneswar', 'Cuttack', 'Rourkela', 'Puri', 'Sambalpur', 'Angul', 'Balangir',
    'Balasore', 'Bargarh', 'Bhadrak', 'Boudh', 'Deogarh', 'Dhenkanal', 'Gajapati',
    'Ganjam', 'Jagatsinghpur', 'Jajpur', 'Jharsuguda', 'Kalahandi', 'Kandhamal',
    'Kendrapara', 'Kendujhar', 'Khordha', 'Koraput', 'Malkangiri', 'Mayurbhanj',
    'Nabarangpur', 'Nayagarh', 'Nuapada', 'Rayagada', 'Subarnapur', 'Sundargarh',
  ],
  Puducherry: ['Puducherry', 'Karaikal', 'Mahe', 'Yanam'],
  Punjab: [
    'Chandigarh', 'Ludhiana', 'Amritsar', 'Jalandhar', 'Patiala', 'Mohali', 'Bathinda',
    'Barnala', 'Faridkot', 'Fatehgarh Sahib', 'Fazilka', 'Ferozepur',
    'Gurdaspur', 'Hoshiarpur', 'Kapurthala', 'Malerkotla', 'Mansa', 'Moga',
    'Pathankot', 'Rupnagar', 'Sangrur', 'Shaheed Bhagat Singh Nagar',
    'Sri Muktsar Sahib', 'Tarn Taran',
  ],
  Sikkim: ['Gangtok', 'Gyalshing', 'Mangan', 'Namchi', 'Pakyong', 'Soreng'],
  Tripura: [
    'Agartala', 'Dhalai', 'Gomati', 'Khowai', 'North Tripura', 'Sepahijala',
    'South Tripura', 'Unakoti', 'West Tripura',
  ],
  Uttarakhand: [
    'Dehradun', 'Haridwar', 'Nainital', 'Rishikesh', 'Haldwani', 'Roorkee',
    'Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Pauri Garhwal', 'Pithoragarh',
    'Rudraprayag', 'Tehri Garhwal', 'Udham Singh Nagar', 'Uttarkashi',
  ],
};

const sortAlpha = (list: Iterable<string>) => Array.from(list).sort((a, b) => a.localeCompare(b));

export const STATES = sortAlpha(new Set([...LAUNCH_STATES, ...Object.keys(STATE_DISTRICTS)]));
export const DISTRICTS = sortAlpha(new Set([...LAUNCH_DISTRICTS, ...Object.values(STATE_DISTRICTS).flat()]));

const ALL_MAPPED_DISTRICTS = new Set(Object.values(STATE_DISTRICTS).flat());
const unique = (list: string[]) => Array.from(new Set(list.filter(Boolean)));

/** All known districts (admin settings + per-state defaults), deduplicated and sorted alphabetically. */
export const allDistricts = (metaDistricts?: string[]) =>
  sortAlpha(unique([...(metaDistricts?.length ? metaDistricts : DISTRICTS), ...Object.values(STATE_DISTRICTS).flat()]));

/** Districts/cities belonging to the selected state, sorted alphabetically. */
export function districtsForState(state: string, metaDistricts?: string[], currentValue?: string): string[] {
  const mapped = STATE_DISTRICTS[state];
  const base = metaDistricts?.length ? metaDistricts : DISTRICTS;
  if (!mapped) return sortAlpha(currentValue ? withValue(base, currentValue) : base);
  const fromMeta = base.filter(d => mapped.includes(d));
  const list = sortAlpha(unique([...fromMeta, ...mapped]));
  if (currentValue && !list.includes(currentValue) && !ALL_MAPPED_DISTRICTS.has(currentValue)) {
    return sortAlpha([currentValue, ...list]);
  }
  return list;
}

/** Ensures the selected district belongs to `state` (falling back to its first district). */
export function resolveDistrictForState(state: string, currentDistrict: string, metaDistricts?: string[]): string {
  const list = districtsForState(state, metaDistricts, currentDistrict);
  return list.includes(currentDistrict) ? currentDistrict : list[0] ?? '';
}

/** Vehicle types the client picks before entering the number plate. */
export const VEHICLE_TYPES = [
  { key: 'bike', label: 'Bike / scooter' },
  { key: 'car', label: 'Car' },
  { key: 'auto', label: 'Auto-rickshaw' },
  { key: 'commercial', label: 'Truck / commercial' },
  { key: 'other', label: 'Other' },
] as const;

export type VehicleType = (typeof VEHICLE_TYPES)[number]['key'];
export const vehicleTypeLabel = (k?: string) => VEHICLE_TYPES.find(v => v.key === k)?.label ?? 'Vehicle';

/** Indian number plate, spaces optional: MP09AB1234, DL3CAB1234, 22BH1234AA. */
export const plateOk = (n: string) => /^([A-Z]{2}\d{1,2}[A-Z]{0,3}\d{4}|\d{2}BH\d{4}[A-Z]{1,2})$/.test(n.replace(/[\s-]/g, '').toUpperCase());

/** "mp09ab1234" → "MP 09 AB 1234" */
export function platePretty(n: string) {
  const c = n.replace(/[\s-]/g, '').toUpperCase();
  const m = c.match(/^([A-Z]{2})(\d{1,2})([A-Z]{0,3})(\d{4})$/);
  return m ? [m[1], m[2].padStart(2, '0'), m[3], m[4]].filter(Boolean).join(' ') : c;
}

export const DOC_STEPS = [
  { key: 'districtBar', title: 'District Bar Association card', hint: 'Photograph your District Bar Association membership card. Both sides if it has text on the back.' },
  { key: 'stateBar', title: 'State Bar Council certificate', hint: 'Photograph the certificate issued by your State Bar Council. Our team checks it against your enrolment number.' },
  { key: 'enrolment', title: 'Enrolment certificate', hint: 'Photograph your enrolment certificate or a clear copy of it.' },
  { key: 'cop', title: 'Certificate of Practice (COP)', hint: 'Photograph your Certificate of Practice (COP) or a clear copy of it.' },
  { key: 'aadhaarFront', title: 'Aadhaar (front)', hint: 'Photograph the front of your Aadhaar card. Only our verification team can see it.' },
  { key: 'aadhaarBack', title: 'Aadhaar (back)', hint: 'Photograph the back of your Aadhaar card, with the address readable.' },
] as const;

export type DocKey = (typeof DOC_STEPS)[number]['key'];

export const FAQS = [
  { q: 'Will the advocate see my phone number?', a: 'No. You and your advocate talk through private chat in the app. Neither side\'s phone number is shared.' },
  { q: 'When does the advocate get paid?', a: 'Your payment is held by Vakeelbhai. It is released after you confirm the work is done, or automatically after 7 days if you don\'t raise a dispute.' },
  { q: 'How are advocates verified?', a: 'Our team checks each advocate\'s District Bar Association card, State Bar Council certificate, enrolment certificate and Aadhaar before their profile goes live.' },
  { q: 'Can I get a refund?', a: 'If the work is not done, raise a dispute from the request screen before confirming. Our team reviews it and can refund you.' },
  { q: 'How does the commission work for advocates?', a: 'Vakeelbhai keeps a commission (20% at launch, set by the admin) plus GST on that commission. The rest goes to your wallet when the client confirms.' },
];
