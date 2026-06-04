import {useEffect, useState} from 'react';
import { getProperties,updateProperty } from '../services/propertyService';
import {Edit, Trash } from 'lucide-react';

type Property = {
    _id: string;
    title: string;
    location: string;
    description: string;
    rating: number;
    type: string;
    price: number;
    units: number;
    status: string;
    images: string[];
};

function PropertyPage() {
    const [properties, setProperties] = useState<Property[]>([]);

    useEffect(() => {
        const fetchProperties = async () => {
            const data = await getProperties();
            setProperties(data);
        };


        fetchProperties();
    }, []);

    return (
        <div className="bg-white text-black p-4">
            <h1>Properties</h1>
            <table className="w-full border-collapse mt-4">
                <thead>
                    <tr className="bg-gray-100 text-left text-sm text-gray-500">
                        <th className="p-3 font-medium">Name</th>
                        <th className="p-3 font-medium">Location</th>
                        <th className="p-3 font-medium">Type</th>
                        <th className="p-3 font-medium">Price</th>
                        <th className="p-3 font-medium">Status</th>
                        <th className="p-3 font-medium">Actions</th>
                    </tr>
                </thead>
                <tbody>
                    {properties.map((property) => (
                        <tr className="border-b border-gray-200 hover:bg-gray-50" key={property._id}>
                            <td className="p-3 text-sm text-gray-700">{property.title}</td>
                            <td className="p-3 text-sm text-gray-700">{property.location}</td>
                            <td className="p-3 text-sm text-gray-700">{property.type}</td>
                            <td className="p-3 text-sm text-gray-700">{property.price}</td>
                            <td className="p-3 text-sm text-gray-700">{property.status}</td>
                            <td className="p-3 flex gap-2">
                                <button className="text-blue-500 hover:text-blue-700"
                                onClick={()=> updateProperty(property._id, property)}
                                >
                                    <Edit size={16} />
                                </button>
                                <button className="text-red-500 hover:text-red-700">
                                    <Trash size={16} />
                                </button>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );

}
export default PropertyPage;